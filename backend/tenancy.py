"""Workspace routing and platform control plane. Public tables remain isolated legacy data."""
import os,time,secrets,re,json,uuid,base64,smtplib,ssl
from email.message import EmailMessage
from pathlib import Path
from fastapi import Depends,HTTPException,Request,Response
from pydantic import BaseModel,Field,SecretStr,ConfigDict
from sqlalchemy import text,select,event
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from argon2.exceptions import VerificationError
from .main import (app,engine,Base,Employee,Login,ROOT,database,current,departments,stages,hasher,digest,log,attempts)
from . import enterprise,access
from .migration_001 import migrate

ADMIN="Company CRM Administrator"
ENABLED=os.getenv("CRM_TENANCY")=="1"
OPTIONS=[*stages,"Commercial cases","Employee app"]
KEY=ROOT/".local"/"platform-bootstrap.key"
if ENABLED:
    migrate(engine,Base.metadata)
    with engine.begin() as conn:
        conn.execute(text("select pg_advisory_xact_lock(739125101)"))
        conn.execute(text("""create table if not exists laya_control.password_change_required
            (identity text primary key, created timestamptz not null default now())"""))
        if not conn.scalar(text("""select 1 from information_schema.columns where table_schema='laya_control'
                and table_name='password_change_required' and column_name='expires_at'""")):
            conn.execute(text("""alter table laya_control.password_change_required
                add column if not exists expires_at timestamptz"""))
        if not conn.scalar(text("select count(*) from laya_control.platform")) and not KEY.exists() and not os.getenv("CRM_BOOTSTRAP"):
            with KEY.open("x") as f:f.write(secrets.token_urlsafe(36))

def check(ok,msg="Access denied.",code=403):
    if not ok:raise HTTPException(code,msg)

def sql(db,query,**args):
    return db.execute(text(query),args)

def limit(request,prefix,n=10):
    key=(prefix,request.client.host)
    recent=[t for t in attempts.get(key,[]) if t>time.time()-300]
    check(len(recent)<n,"Too many attempts. Try again later.",429)
    attempts[key]=recent+[time.time()]

def secure_cookie(res,name,token):
    res.set_cookie(name,token,max_age=28800,httponly=True,samesite="strict",secure=os.getenv("SECURE_COOKIE")=="1")

def enter(db,tid):
    sql(db,"SELECT set_config('laya.tenant',:tid,true)",tid=str(tid))
    sql(db,"SET LOCAL ROLE laya_workspace_v1")
    sql(db,"SET LOCAL search_path TO laya_shared")
    db.info["tenant"]=str(tid)

def settings(db):
    return sql(db,"select settings from company_info order by revision desc limit 1").scalar_one()

def route(db,request):
    if request.url.path in {"/api/v1/status","/api/v1/login","/api/v1/setup"}:return
    token=request.cookies.get("laya","")
    if not token.startswith("org."):return
    check(ENABLED,"Sign in to continue.",401)
    tid=sql(db,"""select t.id from laya_control.tenants t join laya_control.routes r on t.id=r.tenant
    where r.token=:token and r.expires>extract(epoch from now()) and t.status='Active'""",token=digest(token)).scalar()
    check(tid,"Sign in to continue.",401)
    if request.url.path!='/api/v1/logout':
        db.info["license"]=saas.licensed(db,tid)
    enter(db,tid)
    db.info["company"]=settings(db)
    db.info["enabled"]=set(db.info["company"]["modules"]) & set(db.info.get("license",{}).get("modules",[]))

def control(request:Request):
    check(ENABLED,"Multi-company service unavailable.",503)
    with Session(engine,expire_on_commit=False) as db:
        db.info.update(ip=request.client.host,request_id=str(uuid.uuid4()),actor='anonymous')
        yield db

def audit(db,msg):
    sql(db,"insert into laya_control.events(event) values (:msg)",msg=msg)

def platform(request:Request,db=Depends(control)):
    check(sql(db,"select 1 from laya_control.sessions where token=:t and expires>extract(epoch from now())",t=digest(request.cookies.get("platform",""))).scalar(),"Sign in to platform administration.",403)
    db.info["actor"]="platform/1"
    return db

class Strict(BaseModel):
    model_config=ConfigDict(extra="forbid",str_strip_whitespace=True)
class Address(Strict):
    email:str=Field(max_length=250,pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
class Identity(Address):
    password:SecretStr
    key:SecretStr|None=None
    workspace:str=""
    otp:str=""
    newPassword:SecretStr|None=None

class PlatformLogin(Identity):
    # Only login accepts the single platform account's username.
    email:str=Field(min_length=1,max_length=250)

def bootstrap_key():
    return os.getenv("CRM_BOOTSTRAP") or (KEY.read_text().strip() if KEY.exists() else "")

@app.get("/api/v1/entry")
def entry(db=Depends(control)):
    row=sql(db,"select public_registration from laya_control.platform").first()
    result = dict(bootstrap=not row,public=bool(row and row[0] and delivery.enabled(db)),support=os.getenv("CRM_SUPPORT",""))
    preferred = os.getenv("CRM_SIGNIN_WORKSPACE", "").strip().lower()
    if preferred:
        workspace = sql(db, """select code,name from laya_control.tenants
            where (code=:key or slug=:key) and status='Active'
            order by (code=:key) desc limit 1""", key=preferred).first()
        result["workspaces"] = [] if not workspace else [{
            "code": workspace.code,
            "name": os.getenv("CRM_SIGNIN_WORKSPACE_LABEL", "").strip() or workspace.name,
        }]
    return result

@app.post("/api/v1/platform/bootstrap")
def bootstrap(data:Identity,request:Request,db=Depends(control)):
    limit(request,"bootstrap")
    sql(db,"SELECT pg_advisory_xact_lock(739125021)")
    check(not sql(db,"select count(*) from laya_control.platform").scalar(),"Bootstrap closed.",410)
    secret=bootstrap_key()
    check(secret and data.key and secrets.compare_digest(data.key.get_secret_value().encode(),secret.encode()),"Invalid bootstrap key.")
    check(12<=len(data.password.get_secret_value())<=256,"Use 12–256 characters.",422)
    sql(db,"insert into laya_control.platform(id,email,password) values (1,:e,:p)",e=data.email.lower(),p=hasher.hash(data.password.get_secret_value()))
    audit(db,"Platform administrator initialized")
    db.commit()
    if not os.getenv("CRM_BOOTSTRAP"):KEY.unlink(missing_ok=True)
    return {"ok":True}

def matches(row,data):
    try:return bool(row and hasher.verify(row.password,data.password.get_secret_value()))
    except VerificationError:return False


def complete_password_change(db, identity, data, employee=None, tid=None):
    required = sql(db, """select expires_at is not null and expires_at<=clock_timestamp() as expired
        from laya_control.password_change_required where identity=:identity for update""",
        identity=identity).first()
    if required is None:
        check(data.newPassword is None, "Password change has already been completed.",409)
        return True
    check(not required.expired, "Activation expired. Contact your workspace administrator.",403)
    if data.newPassword is None:
        return False
    password = data.newPassword.get_secret_value()
    check(12<=len(password)<=256, "Use 12–256 characters for the new password.",422)
    check(password != data.password.get_secret_value(), "Choose a different password.",422)
    if employee is None:
        sql(db,"update laya_control.platform set password=:p where id=1",p=hasher.hash(password))
    else:
        sql(db,"update laya_shared.employees set password=:p where tenant_id=:t and id=:u",
            p=hasher.hash(password),t=tid,u=employee)
    sql(db,"delete from laya_control.password_change_required where identity=:identity",identity=identity)
    saas.event(db,"Temporary password replaced",tid,actor=identity)
    return True

@app.post("/api/v1/platform/login")
def platform_login(data:PlatformLogin,request:Request,response:Response,db=Depends(control)):
    limit(request,"platform")
    candidate=sql(db,"select password from laya_control.platform where id=1 and (email=:e or :e='admin') for update",e=data.email.lower()).first()
    saas.authenticate(db,'platform/1' if candidate else 'platform/unknown',matches(candidate,data),data.otp)
    if not complete_password_change(db,"platform/1",data):
        db.commit()
        return {"passwordChangeRequired":True}
    t=secrets.token_urlsafe(32)
    sql(db,"insert into laya_control.sessions values (:t,:exp)",t=digest(t),exp=int(time.time())+28800)
    audit(db,"Platform signed in")
    db.commit()
    secure_cookie(response,"platform",t)
    return {"ok":True}

@app.post("/api/v1/platform/logout")
def signout(request:Request,response:Response,db=Depends(platform)):
    sql(db,"delete from laya_control.sessions where token=:t",t=digest(request.cookies.get("platform","")))
    db.commit()
    response.delete_cookie("platform")
    return {"ok":True}

@app.get("/api/v1/platform")
def overview(db=Depends(platform)):
    return dict(companies=[dict(r) for r in sql(db,"select code,name,slug,status,created from laya_control.tenants order by created desc").mappings()],
        events=[dict(r) for r in sql(db,"select at,event from laya_control.events order by id desc limit 80").mappings()],
        smtp=delivery.enabled(db),public=sql(db,"select public_registration from laya_control.platform").scalar())

class Mode(Strict):
    public:bool
@app.post("/api/v1/platform/mode")
def mode(data:Mode,db=Depends(platform)):
    check(not data.public or delivery.enabled(db),"Set up SMTP before enabling public registration.",409)
    sql(db,"update laya_control.platform set public_registration=:v",v=data.public)
    audit(db,"Public registration "+str(data.public));db.commit()
    return {"ok":True}

class Status(Strict):
    status:str
@app.post("/api/v1/platform/status/{code}")
def change_status(code:str,data:Status,db=Depends(platform)):
    check(data.status in ("Active","Suspended","Archived"),"Invalid status.",422)
    tid=sql(db,"select id from laya_control.tenants where code=:c",c=code).scalar()
    check(tid,"Unknown tenant.",404)
    saas.lifecycle(db,tid,data.status,"Platform status change")
    return {"ok":True}

class OrganizationRequest(Strict):
    name:str=Field(min_length=1,max_length=100)

def invitation_job(db,name,trial=True):
    check(not any(ord(c)<32 for c in name) and any(c.isalnum() for c in name),"Enter a valid organization name.",422)
    name=' '.join(name.split())
    sql(db,"select pg_advisory_xact_lock(739125029)")
    check(sql(db,"select 1 from laya_control.platform").scalar(),"Platform setup is required first.",409)
    if trial:
        check(sql(db,"select config->>'status' from laya_control.plans where code='FREE_TRIAL'").scalar()=='Active','Trial registrations are unavailable.',409)
    # Do not let an anonymous resend cancel someone else's pending code.
    if trial:
        recent=sql(db,"""select count(*) from laya_control.jobs where organization is not null and is_public
          and issued>now()-interval '1 hour'""").scalar()
        check(recent<12,'Too many requests. Please try later.',429)
        check(not sql(db,"""select 1 from laya_control.jobs where lower(organization)=lower(:n) and is_public
          and issued>now()-interval '60 seconds'""",n=name).first(),'A code was already requested. Wait one minute before requesting another.',429)
    token=secrets.token_hex(12).upper()
    tracking=uuid.uuid4()
    sql(db,"""insert into laya_control.jobs(token,email,expires,is_public,organization,tracking)
      values(:t,:e,:exp,:p,:n,:tracking)""",p=trial,t=digest(token),e=delivery.SENDER,exp=int(time.time())+86400,n=name,tracking=tracking)
    delivery.enqueue(db,'Invitation',delivery.SENDER,'LAYA CRM organization invitation',
       f'Organization: {name}\nOnly use this code if you recognize the request. It expires in 24 hours.\n\nInvitation code: '+token,
       key='registration/'+str(tracking))
    audit(db,'Organization invitation queued')
    db.commit()
    return invitation_status(db,tracking)

def invitation_status(db,tracking):
    state=sql(db,"""select case when j.tenant is not null then 'Used'
        when j.expires<=extract(epoch from now()) then 'Expired'
        else q.state end from laya_control.jobs j join laya_control.outbox q on q.dedup='registration/'||j.tracking::text
        where j.tracking=:id""",id=tracking).scalar()
    check(state,'Request unavailable.',404)
    return dict(request=str(tracking),state=state,configured=delivery.enabled(db))

@app.get('/api/v1/registration/status/{tracking}')
def invitation_progress(tracking:uuid.UUID,db=Depends(control)):
    return invitation_status(db,tracking)

@app.post("/api/v1/platform/invite")
def invitation(data:OrganizationRequest,db=Depends(platform)):
    return invitation_job(db,data.name,False)

@app.post("/api/v1/registration/send-code")
@app.post("/api/v1/public-invite")
def public_invite(data:OrganizationRequest,request:Request,db=Depends(control)):
    limit(request,"invite",3)
    if request.url.path.endswith("public-invite"):check(entry(db)["public"])
    return invitation_job(db,data.name)

class Ticket(Strict):
    token:SecretStr

def job(db,data):
    row=sql(db,"select * from laya_control.jobs where token=:t and expires>extract(epoch from now()) for update",t=digest(data.token.get_secret_value())).first()
    check(row,"Invalid or expired registration code.")
    return row

class OpenTicket(Ticket):
    name:str=Field("",max_length=100)

@app.post("/api/v1/registration/open")
def resume(data:OpenTicket,request:Request,db=Depends(control)):
    limit(request,"verify_invitation",20)
    j=job(db,data)
    if j.organization:
        check(j.organization.casefold()==" ".join(data.name.split()).casefold(),"This invitation does not match the organization name.",403)
    check(not j.tenant,"Invitation already used.",410)
    return dict(email=j.email,name=j.organization,draft=j.draft,departments=departments,modules=OPTIONS)

class Setup(Ticket):
    profile:dict[str,str]
    branches:list[dict[str,str]]=Field(max_length=100)
    departments:list[str]=Field(max_length=100)
    modules:list[str]
    business:dict[str,str]
    step:int=Field(ge=0,le=7)

def clean(data):
    v=data.model_dump(include={"profile","business","modules","branches","departments","step"})
    check(len(json.dumps(v))<900000,"Draft too large.",422)
    for k in ("password","confirm","token","secret"):
        check(all(k not in key.lower() for key in data.profile),"Unsupported setting.",422)
    return v

@app.post("/api/v1/registration/draft")
def draft(data:Setup,db=Depends(control)):
    j=job(db,data);check(not j.tenant)
    check(not j.organization or data.profile.get("legal")==j.organization,"Use the organization name from the invitation.",422)
    sql(db,"update laya_control.jobs set draft=cast(:v as jsonb) where token=:t",v=json.dumps(clean(data)),t=j.token)
    db.commit()
    return {"ok":True}

class Launch(Setup):
    password:SecretStr
    confirmation:bool
    files:list[str]=Field(default_factory=list,max_length=5)

def validate(v):
    p=v["profile"]
    for key in ("legal","display","first","last","username","branch","department","code","slug"):
        check(p.get(key) and len(p[key])<=100,"Required or invalid field · "+key,422)
    for k in ("slug","code"):
        s=p[k].lower()
        check(re.fullmatch("[a-z][a-z0-9-]{2,39}",s) and s not in {"system","admin","support","api","www","platform","laya","legacy","login","app"},"Choose an available workspace name and company code.",422)
        p[k]=s
    check(re.fullmatch("#[a-fA-F0-9]{6}",p.get("primary","#e41f07")),"Invalid brand color.",422)
    check(p.get("brandMode", "logo") in ("both", "logo", "name"), "Invalid branding display option.", 422)
    check(p.get("logoPosition", "left") in ("left", "right", "top", "bottom"), "Invalid logo position.", 422)
    if p.get("logo"):
        check(len(p["logo"])<=666700,"Logo exceeds 500 KB.",422)
        check(re.fullmatch(r"data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+",p["logo"]),"Use a PNG, JPG or WebP logo.",422)
    branches=v["branches"]
    check(branches and all(b.get("name") and b.get("code") for b in branches),"Branch name and code are required.",422)
    for key in ("name","code"):
        check(len({b[key].lower() for b in branches})==len(branches),"Duplicate branch "+key,422)
    check(p["branch"] in [b["name"] for b in branches] and p["department"] in v["departments"],"Check administrator assignments.",422)
    check(all(v["departments"]) and len(set(x.lower() for x in v["departments"]))==len(v["departments"]),"Duplicate or empty department.",422)
    check(set(v["modules"])<=set(OPTIONS),"Unknown module.",422)
    return v


@app.post("/api/v1/registration/launch")
def launch(data:Launch,db=Depends(control)):
    j=job(db,data)
    if j.tenant:
        return {"workspace":sql(db,"select slug from laya_control.tenants where id=:t",t=j.tenant).scalar()}
    v=validate(clean(data))
    p=v["profile"]
    check(not j.organization or p.get("legal")==j.organization,"Use the organization name from the invitation.",422)
    check(data.confirmation and data.step==7 and 12<=len(data.password.get_secret_value())<=256,"Review and confirm the setup and use at least 12 password characters.",422)
    tid=str(uuid.uuid4())
    sql(db,"SELECT pg_advisory_xact_lock(739125022)")
    check(not sql(db,"select 1 from laya_control.tenants where slug in (:s,:c) or code in (:s,:c)",s=p["slug"],c=p["code"]).first(),"Workspace name or code already in use.",409)
    sql(db,"insert into laya_control.tenants(id,code,slug,name,status) values (:t,:code,:slug,:name,'Active')",
        t=tid,code=p["code"],slug=p["slug"],name=p["display"])
    sql(db,"update laya_control.jobs set tenant=:t,draft=null where token=:k",t=tid,k=j.token)
    if j.organization:
        sql(db,"update laya_control.jobs set expires=0 where tenant is null and lower(organization)=lower(:name)",name=j.organization)
    audit(db,"Provisioned "+p["code"])
    if j.is_public:
        cfg=sql(db,"select config from laya_control.plans where code='FREE_TRIAL' for share").scalar_one()
        check((j.organization or entry(db)["public"]) and cfg["status"]=="Active","Public trial registration is closed.",403)
        check(len(v["branches"])<=cfg["branches"] and set(v["modules"])<=set(cfg["modules"]),"Choose trial branches and modules within the plan limits.",422)
        check(sum(len(f) for f in data.files)+len(p.get("logo","")) <= cfg["storage"]*1048576,"Trial storage limit exceeded.",422)
        sql(db,"""insert into laya_control.licenses(tenant,plan,kind,starts,ends,seats,branches,storage,modules,restrictions,activated)
          values(:t,'FREE_TRIAL','Trial',current_date,current_date+cast(:days as integer),:seats,:branches,:storage,cast(:m as jsonb),cast(:r as jsonb),now())""",
          t=tid,days=min(cfg['trial'],cfg['days'])-1,seats=cfg['seats'],branches=cfg['branches'],storage=cfg['storage'],m=json.dumps(cfg['modules']),r=json.dumps(cfg['restrictions']))
    else:
        sql(db,"""insert into laya_control.licenses(tenant,plan,kind,starts,seats,branches,storage,modules,activated)
          values(:t,'LEGACY','Lifetime',current_date,2147483647,2147483647,2147483647,cast(:m as jsonb),now())""",t=tid,m=json.dumps(OPTIONS))
    if delivery.enabled(db):delivery.enqueue(db,'Workspace activated',j.email,'Workspace activated','Sign in with workspace '+p['slug'],tid)
    enter(db,tid)
    provision(db,v,j.email,hasher.hash(data.password.get_secret_value()))
    for i,f in enumerate(data.files):
        try:raw=base64.b64decode(f,validate=True)
        except ValueError:raise HTTPException(422,"Invalid document.")
        check(raw.startswith(b"%PDF-") and len(raw)<=2000000,"Use PDF documents up to 2 MB each.",422)
        sql(db,"insert into company_files(name,content) values (:name,:data)",name=f"registration-{i+1}.pdf",data=raw)
    db.commit()
    return {"workspace":p["slug"]}

def provision(db,v,email,password_hash):
    p=v["profile"]
    admin=Employee(name=p["first"]+" "+p["last"],role=ADMIN,branch=p["branch"],department=p["department"],
        team="General",email=email,password=password_hash)
    db.add(admin);db.flush()
    for b in v["branches"]:
        for d in v["departments"]:
            db.add(enterprise.Unit(branch=b["name"],department=d,team="General"))
    for d in v["departments"]:
        if d not in departments:db.add(access.Department(name=d))
    db.add(enterprise.Membership(employee=admin.id,admin=True,active=True))
    sql(db,"insert into company_info(admin_id,settings,revision) values(:u,cast(:v as jsonb),1)",u=admin.id,v=json.dumps(v))
    log(db,admin,"Organization provisioned · "+p["code"])
    db.flush()
    return admin.id

def public_brand(profile):
    brand = {
        key: profile[key]
        for key in ("display", "logo", "primary", "slug", "code", "brandMode", "logoPosition")
        if key in profile
    }
    brand.setdefault("brandMode", "logo")
    return brand


def tenant(db,key):
    return sql(db,"select id from laya_control.tenants where (code=:k or slug=:k) and status='Active'",k=key.lower()).scalar()

@app.get("/api/v1/branding/{workspace}")
def branding(workspace:str,db=Depends(control)):
    tid=tenant(db,workspace);check(tid,"Workspace unavailable.",404)
    enter(db,tid)
    p=settings(db)["profile"]
    return public_brand(p)

class CompanyIdentity(Strict):
    otp:str=""
    remember:bool=False
    email:str=Field(min_length=1,max_length=250)
    workspace:str=Field(min_length=3,max_length=40)
    password:SecretStr
    newPassword:SecretStr|None=None

@app.post("/api/v1/company-login")
def company_login(data:CompanyIdentity,request:Request,response:Response,db=Depends(control)):
    limit(request,"company")
    tid=tenant(db,data.workspace)
    check(tid,"Workspace unavailable or suspended. Contact your administrator.")
    saas.licensed(db,tid,True)
    person=sql(db,"""select e.id,e.password from laya_shared.employees e where e.tenant_id=:t and e.archived_at is null and
        (e.email=:e or (:isname and lower(e.login_alias)=:e) or (:isname and e.id=(select admin_id from laya_shared.company_info where tenant_id=:t and revision=1
         and lower(settings->'profile'->>'username')=:e))) for update of e""",t=tid,e=data.email.lower(),isname="@" not in data.email).first()
    saas.authenticate(db,str(tid)+'/'+(str(person.id) if person else 'unknown'),matches(person,data),data.otp,tid)
    if not complete_password_change(db,f"{tid}/{person.id}",data,person.id,tid):
        db.commit()
        return {"passwordChangeRequired":True}
    # The complete opaque token, including issuance time, is authenticated by its stored digest.
    token=f"org.{int(time.time())}."+secrets.token_urlsafe(36)
    duration=saas.prefs(db)['sessionHours']*3600
    expiry=int(time.time())+duration
    sql(db,"insert into laya_control.routes values (:k,:t,:e)",k=digest(token),t=tid,e=expiry)
    enter(db,tid)
    user=db.get(Employee,person.id)
    check(user and enterprise.active(db,user.id),"Account suspended.")
    attempts.pop(("company",request.client.host),None)
    db.add(Login(digest=digest(token),employee=user.id,expires=expiry))
    log(db,user,"Signed in")
    db.commit()
    response.set_cookie("laya",token,max_age=duration if data.remember else None,httponly=True,samesite="strict",secure=request.url.scheme=="https" or os.getenv("SECURE_COOKIE")=="1")
    return {"ok":True}

@app.post("/api/v1/discover")
def discover(data:Address,request:Request,db=Depends(control)):
    limit(request,"discovery",3)
    check(delivery.enabled(db),"Contact your administrator for the workspace code. Email delivery is not configured.",409)
    slugs=[]
    for row in sql(db,"select id,slug from laya_control.tenants where status='Active'").all():
        with Session(engine) as scoped:
            enter(scoped,row.id)
            if scoped.scalar(select(Employee.id).where(Employee.email==data.email.lower())):slugs.append(row.slug)
    if slugs:
        delivery.enqueue(db,'Workspace discovery',data.email,"Your LAYA workspaces","Your workspace codes are "+", ".join(slugs))
        db.commit()
    return {"ok":True}

def company_admin(user=Depends(current),db=Depends(database)):
    check(db.info.get("tenant") and user.role==ADMIN)
    return user

@app.get("/api/v1/company")
def config(user=Depends(company_admin),db=Depends(database)):
    lic=db.info["license"]
    return dict(config=settings(db),options=lic["modules"],license=lic,documents=[dict(r) for r in sql(db,"select id,name from company_files").mappings()],
        history=[dict(r) for r in sql(db,"select revision,created from company_info order by revision desc").mappings()])

@app.get("/api/v1/company/files/{fid}")
def file(fid:int,user=Depends(company_admin),db=Depends(database)):
    raw=sql(db,"select content from company_files where id=:i",i=fid).scalar()
    check(raw,"Document unavailable.",404)
    return Response(bytes(raw),media_type="application/octet-stream",headers={"Content-Disposition":f'attachment; filename="registration-{fid}.pdf"',"X-Content-Type-Options":"nosniff"})

class Update(Strict):
    branch:dict[str,str]|None=None
    department:str=Field(default="",max_length=80)
    revision:int
    profile:dict[str,str]
    business:dict[str,str]
    modules:list[str]

@app.put("/api/v1/company")
def configure(data:Update,user=Depends(company_admin),db=Depends(database)):
    saas.quota(db,data.branch.get('name') if data.branch else None)
    lic=db.info["license"]
    check(set(data.modules)<=set(lic["modules"]),"Module unavailable under this license.",403)
    check(len(data.profile.get('logo','').encode())+sql(db,"select coalesce(sum(octet_length(content)),0) from company_files").scalar()<=lic['storage']*1048576,"Storage limit reached.",409)
    sql(db,"select id from company_info order by id limit 1 for update")
    sql(db,"SELECT pg_advisory_xact_lock(hashtext(current_setting('laya.tenant')))")
    latest=sql(db,"select settings,revision from company_info order by revision desc limit 1").first()
    check(latest.revision==data.revision,"Settings changed. Reload before editing.",409)
    v=latest.settings
    for key in ("code","slug","branch","department","username"):
        check(data.profile.get(key)==v["profile"].get(key),"Workspace identity cannot be changed.")
    v.update(profile=data.profile,business=data.business,modules=data.modules)
    if data.branch:
        check(len(v["branches"])<100 and len(data.branch.get("name",""))<=80,"Invalid branch or branch limit reached.",422)
        v["branches"].append(data.branch)
    if data.department:
        check(len(v["departments"])<100 and data.department.casefold() not in {d.casefold() for d in access.department_names(db)},"Duplicate department or department limit reached.",422)
        v["departments"].append(data.department)
        if data.department not in departments:db.add(access.Department(name=data.department))
    validate(v)
    check(len(json.dumps(v))<900000,"Settings too large.",422)
    if data.branch or data.department:
        existing=set(enterprise.units(db))
        for b in v["branches"]:
            for d in v["departments"]:
                if (b==data.branch or d==data.department) and (b["name"],d,"General") not in existing:
                    db.add(enterprise.Unit(branch=b["name"],department=d,team="General"))
        db.flush()
    sql(db,"insert into company_info(admin_id,settings,revision) values(:u,cast(:v as jsonb),:r)",u=user.id,v=json.dumps(v),r=data.revision+1)
    log(db,user,"Company settings revision "+str(data.revision+1));db.commit()
    return {"ok":True}



from . import migration_002
if ENABLED:migration_002.migrate(engine,OPTIONS)
if ENABLED:
    with engine.begin() as conn:
        conn.exec_driver_sql("alter table laya_control.jobs add column if not exists is_public boolean not null default false")
        conn.exec_driver_sql("alter table laya_control.jobs add column if not exists organization text, add column if not exists tracking uuid, add column if not exists issued timestamptz default now()")
        conn.exec_driver_sql("create unique index if not exists registration_tracking on laya_control.jobs(tracking)")
from . import delivery,saas,recovery,mobile,registers
if ENABLED:registers.migrate(engine)
