import re
import hashlib
import os
import secrets
import time
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import Column, ForeignKey, Integer, String, create_engine, select, update, event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Session

ROOT = Path(__file__).resolve().parents[1]
(ROOT / ".local").mkdir(exist_ok=True)
engine = create_engine(os.getenv("DATABASE_URL", f"sqlite:///{ROOT}/.local/laya.db"), hide_parameters=True)
if engine.dialect.name == "sqlite":
    @event.listens_for(engine, "connect")
    def enable_fk(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

class Base(DeclarativeBase):
    pass

class Employee(Base):
    __tablename__ = "employees"
    id = Column(Integer, primary_key=True)
    email = Column(String, unique=True, nullable=False)
    name = Column(String, nullable=False)
    password = Column(String, nullable=False)
    role = Column(String, nullable=False)
    branch = Column(String, nullable=False)
    department = Column(String, nullable=False)
    team = Column(String, nullable=False)

class Login(Base):
    __tablename__ = "sessions"
    digest = Column(String, primary_key=True)
    employee = Column(ForeignKey("employees.id"), nullable=False)
    expires = Column(Integer, nullable=False)

class Record(Base):
    __tablename__ = "records"
    id = Column(Integer, primary_key=True)
    kind = Column(String, nullable=False, index=True)
    title = Column(String, nullable=False)
    owner = Column(ForeignKey("employees.id"), nullable=False)
    stage = Column(String, nullable=False)
    amount = Column(Integer, nullable=False, default=0)
    due = Column(String, nullable=False, default="")
    notes = Column(String, nullable=False, default="")
    version = Column(Integer, nullable=False, default=1)
    created = Column(String, nullable=False)

class Audit(Base):
    __tablename__ = "audit"
    id = Column(Integer, primary_key=True)
    actor = Column(ForeignKey("employees.id"), nullable=False)
    action = Column(String, nullable=False)
    at = Column(String, nullable=False)

Base.metadata.create_all(engine)
from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(app):
    if tenancy.ENABLED:
        tenancy.delivery.start()
    try:
        yield
    finally:
        if tenancy.ENABLED:
            tenancy.delivery.shutdown()

app = FastAPI(title="Laya CRM",lifespan=lifespan)
hasher = PasswordHasher()
roles = ["MD","CEO","Management","Manager","Team Leader","Team Member"]
departments = ["Sales","Accounts","Support","Purchase","Store","Operations","Tender","HR"]
stages = {
    "Customers":["Active","Inactive"],
    "Leads":["New","Qualified","Proposal","Negotiation","Won","Lost"],
    "Tasks":["Open","In progress","Done"],
    "Projects":["Planned","In progress","Completed"],
    "Tickets":["Open","In progress","Resolved"],
    "Tenders":["Preparing","Submitted","Won","Lost"],
    "Purchase requests":["Draft","Submitted","Returned"],
    "Stock requests":["Open","Reserved","Fulfilled"],
    "Receivables":["Open","Collected"],
    "Leave requests":["Draft","Submitted","Withdrawn"],
}
department_modules = {"Sales":["Leads","Customers"],"Accounts":["Receivables","Customers"],
    "Support":["Tickets","Customers"],"Purchase":["Purchase requests"],"Store":["Stock requests"],
    "Operations":["Projects","Customers"],"Tender":["Tenders","Customers"],"HR":["Leave requests"]}
money = {"Leads","Projects","Tenders","Purchase requests","Receivables"}
from . import registers, assets, asset_profiles
if os.getenv("CRM_TENANCY")=="1":
    stages.update(registers.STAGES)
    stages["Tickets"].append("Closed")
    money.update(set(registers.STAGES)-{"Vendors","Recruitment","Offboarding"})
attempts = {}

def database(request: Request):
    with Session(engine, expire_on_commit=False) as db:
        tenancy.route(db,request)
        yield db

def now():
    return datetime.now(timezone.utc).isoformat()

def log(db, actor, action):
    db.add(Audit(actor=actor.id, action=action, at=now()))

@app.middleware("http")
async def protect(request: Request, call_next):
    subnet = os.getenv("CRM_LAN_SUBNET")
    if subnet:
        from ipaddress import ip_address, ip_network

        peer = ip_address(request.client.host)
        if not peer.is_loopback and peer not in ip_network(subnet, strict=False):
            return Response(status_code=403)
    if os.getenv("SECURE_COOKIE")=="1" and request.url.scheme!="https":
        return Response(status_code=403)
    if request.url.path=="/api/v1/setup" and tenancy.ENABLED:
        return Response(status_code=410)
    if request.method not in ("GET","HEAD") and request.headers.get("x-laya") != "web":
        return Response(status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response

def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

def current(request: Request, db=Depends(database)):
    login = db.get(Login, digest(request.cookies.get("laya","")))
    if not login or login.expires <= time.time():
        raise HTTPException(401, "Sign in to continue.")
    if not enterprise.active(db,login.employee):
        raise HTTPException(401,"Account suspended.")
    person=db.get(Employee, login.employee)
    if request.url.path.startswith("/api/v1/assets/qr/") or request.url.path == "/api/v1/me/asset-scan":
        if not assets.qr_workspace(db):
            raise HTTPException(404, "QR management unavailable.")
    if db.info.get("tenant") and request.url.path in ("/api/v1/me/password","/api/v1/me/asset-scan") and request.method == "POST":
        return person  # Self only. No target account is accepted.
    if request.method == "GET" and re.fullmatch(r"/api/v1/employee-photo/[0-9a-f-]{36}",request.url.path):
        return person  # The photo endpoint checks ownership and company administration.
    if db.info.get("tenant") and request.url.path in ("/api/v1/work-mail","/api/v1/work-mail/connect","/api/v1/work-mail/complete"):
        return person
    if person.role==tenancy.ADMIN and request.url.path in ("/api/v1/governance","/api/v1/governance/provider","/api/v1/governance/retry","/api/v1/governance/service"):
        return person
    if person.role==asset_profiles.ADMIN:
        path=request.url.path
        # The shared archive handlers also check the record kind and licensed actions.
        if not (
            path in ("/api/v1/workspace","/api/v1/export/IT assets","/api/v1/import/IT assets","/api/v1/archive")
            or path.startswith("/api/v1/assets/")
            or re.fullmatch(r"/api/v1/records(?:/[0-9]+(?:/archive|/restore)?)?",path)
        ):
            raise HTTPException(403,"IT assets access only.")
    if person.role in registers.PORTALS and request.url.path not in ("/api/v1/workspace","/api/v1/portal/request") and not request.url.path.startswith("/api/v1/portal/ticket/"):
        raise HTTPException(403,"Portal access only.")
    if person.role==tenancy.ADMIN and not re.fullmatch(r"/api/v1/(?:records(?:/[0-9]+(?:/archive|/restore)?)?|archive|export/Projects|import/Projects)",request.url.path) and request.url.path not in ("/api/v1/workspace","/api/v1/employees","/api/v1/organization","/api/v1/organization/units","/api/v1/company","/api/v1/mobile","/api/v1/mobile/punch","/api/v1/mobile/report","/api/v1/mobile/leave","/api/v1/mobile/payslips","/api/v1/mobile/calendar","/api/v1/mobile/assets","/api/v1/mobile/assets/approvers","/api/v1/mobile/history","/api/v1/mobile/service","/api/v1/mobile/support","/api/v1/mobile/policy","/api/v1/menu/shortcuts","/api/v1/people/holidays","/api/v1/people/designations") and not request.url.path.startswith(("/api/v1/company/files/","/api/v1/mobile/manage","/api/v1/mobile/receipt/")):
        raise HTTPException(403,"Separate business authorization required.")
    return person

def profile(user):
    return {key:getattr(user,key) for key in ("id","name","email","role","branch","department","team")}

def modules(user):
    if user.role=="Company CRM Administrator":return []
    if user.role in roles[:3]:
        return list(stages)
    return list(dict.fromkeys(["Tasks","Leave requests",*department_modules.get(user.department,[])]))

def scope(user, query):
    if user.role in ("MD","CEO","Company CRM Administrator",asset_profiles.ADMIN):
        return query
    query = query.where(Employee.branch == user.branch)
    if user.role == "Management":
        return query
    query = query.where(Employee.department == user.department)
    if user.role == "Manager":
        return query
    if user.role == "Team Leader":
        return query.where(Employee.team == user.team)
    return query.where(Employee.id == user.id)

class Credentials(BaseModel):
    email: str = Field(min_length=3,max_length=254,pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=1,max_length=256)

class Registration(Credentials):
    name: str = Field(min_length=1,max_length=100)
    branch: str = Field(min_length=1,max_length=80)
    team: str = Field(default="General",max_length=80)
    department: str = "Sales"
    role: str = "Team Member"

def register(db, data, first=False):
    if len(data.password)<12:
        raise HTTPException(422,"Use at least 12 characters for your password.")
    if data.department not in access.department_names(db):
        raise HTTPException(422,"Choose a valid department.")
    if data.role not in roles and not (db.info.get("tenant") and data.role in registers.PORTALS):
        raise HTTPException(422,"Choose a valid role.")
    if not all(s.strip() for s in (data.name,data.branch,data.team)):
        raise HTTPException(422,"Name, branch and team are required.")
    user = Employee(name=data.name.strip(),email=data.email.lower(),branch=data.branch.strip(),
        team=data.team.strip(),department=data.department,role="MD" if first else data.role,password=hasher.hash(data.password))
    db.add(user)
    try:
        db.flush()
        if first:
            db.add(SetupLock(id=1))
            db.flush()
    except IntegrityError:
        raise HTTPException(409,"Workspace or email already registered.")
    return user

class SetupLock(Base):
    __tablename__ = "workspace_setup"
    id = Column(Integer,primary_key=True)

SetupLock.__table__.create(engine,checkfirst=True)

def issue(db, response, user):
    token = secrets.token_urlsafe(32)
    db.add(Login(digest=digest(token),employee=user.id,expires=int(time.time())+28800))
    log(db,user,"Signed in")
    db.commit()
    response.set_cookie("laya",token,max_age=28800,httponly=True,samesite="strict",secure=os.getenv("SECURE_COOKIE")=="1")
    return profile(user)

@app.get("/api/v1/status")
def status(db=Depends(database)):
    return {"setup":os.getenv("CRM_TENANCY")!="1" and db.scalar(select(Employee.id).limit(1)) is None}

@app.post("/api/v1/setup")
def setup(data: Registration,response:Response,db=Depends(database)):
    if db.scalar(select(Employee.id).limit(1)) is not None:
        raise HTTPException(409,"Workspace already configured.")
    return issue(db,response,register(db,data,True))

@app.post("/api/v1/login")
def login(data:Credentials,request:Request,response:Response,db=Depends(database)):
    key = request.client.host
    recent = [t for t in attempts.get(key,[]) if time.time()-t<300]
    if len(recent)>=10:
        raise HTTPException(429,"Too many attempts. Retry in five minutes.")
    attempts[key] = recent+[time.time()]
    user = db.scalar(select(Employee).where(Employee.email==data.email.lower()))
    try:
        if user and enterprise.active(db,user.id) and hasher.verify(user.password,data.password):
            attempts.pop(key,None)
            return issue(db,response,user)
    except VerificationError:
        pass
    raise HTTPException(401,"Incorrect email or password.")

@app.post("/api/v1/logout")
def logout(request:Request,response:Response,db=Depends(database)):
    session=db.get(Login,digest(request.cookies.get("laya","")))
    if session:
        db.delete(session)
        db.commit()
    response.delete_cookie("laya")
    return {"ok":True}

def portal_kinds(db,user):
    deny=set(db.info.get("license",{}).get("restrictions",[]))
    return [k for k in registers.PORTALS.get(user.role,[]) if k in db.info.get("enabled",set()) and "View" not in deny]

class PortalRequest(BaseModel):
    title:str=Field(min_length=1,max_length=160)

@app.post("/api/v1/portal/request")
def portal_request(data:PortalRequest,user=Depends(current),db=Depends(database)):
    kind="Tickets" if user.role=="Customer" else "Quotations"
    enterprise.check(kind in portal_kinds(db,user) and "Create" not in db.info["license"]["restrictions"])
    enterprise.check(data.title.strip(),"Enter a subject.",422)
    row=Record(kind=kind,owner=user.id,title=data.title.strip(),stage=stages[kind][0],created=now())
    db.add(row)
    db.flush()
    operations.route_request(db,user,row)
    enterprise.track(db,row.id,user.id)
    log(db,user,f"Portal submission {kind} #{row.id}")
    db.commit()
    return {"id":row.id}

@app.get("/api/v1/workspace")
def workspace(user=Depends(current),db=Depends(database)):
    if user.role in registers.PORTALS:
        kinds=portal_kinds(db,user)
        rows=db.scalars(select(Record).where((Record.owner==user.id)|Record.id.in_(operations.shares(db,user.id)),Record.kind.in_(kinds),~Record.id.in_(select(access.Archived.record))).order_by(Record.id.desc()))
        return dict(portal=True,user=profile(user),company=tenancy.public_brand(db.info["company"]["profile"]),stages={k:stages[k] for k in kinds},
            portalCreate="Create" not in db.info["license"]["restrictions"],records=[dict(id=r.id,title=r.title,kind=r.kind,stage=r.stage,due=r.due,created=r.created,version=r.version) for r in rows])
    rights=access.effective(db,user)
    permissions=access.summary(rights)
    allowed=[k for k in stages if "View" in permissions[k]]
    query=select(Record,Employee).join(Employee,Record.owner==Employee.id).where(Record.kind.in_(allowed),~Record.id.in_(select(access.Archived.record)))
    records=[]
    managed=dict(db.execute(select(commercial.Case.lead,commercial.Case.id)).all())
    for row,owner in db.execute(scope(user,query).order_by(Record.id.desc())):
        if row.kind=="Leave requests" and user.department!="HR" and user.id!=owner.id and user.role!="MD":
            continue
        actions=[a for a in permissions[row.kind] if access.permits(rights,user,row.kind,a,owner)]
        if "View" not in actions:continue
        values={c.name:getattr(row,c.name) for c in Record.__table__.columns}
        if "Value" not in actions:values.pop("amount")
        if "Notes" not in actions:values.pop("notes")
        records.append(dict(**values,caseId=managed.get(row.id),actions=actions,branch=owner.branch,person=owner.name))
    staff=[profile(u) for u in db.scalars(scope(user,select(Employee)).order_by(Employee.name))
           if u.id==user.id or any(access.fits(user,u,n) and any("View" in v for v in m.values()) for n,m,_ in rights)]
    result={"permissions":permissions,"manageRoles":access.manager(db,user),"directory":user.role=="MD" or enterprise.technical(db,user),"user":profile(user),"staff":staff,"records":records,"stages":{k:stages[k] for k in allowed},"money":list(money)}
    if db.info.get("tenant"):
        p=db.info["company"]["profile"]
        result["groups"]=registers.GROUPS
        result["menuShortcuts"]=menu_shortcuts.visible(db.info["company"],user)
        result["sources"]=registers.SOURCES
        if rights and rights[0][2]!=user.role:
            result["user"]["jobTitle"]=rights[0][2]
        result["employeePortalOnly"] = bool(
            user.role == "Team Member" and result["user"].get("jobTitle", "").casefold() == "employee"
            and tenancy.mobile.personal_access(db, user)
        )
        visible={r["id"]:r for r in records}
        assets.attach(db,visible)
        from . import asset_navigation
        asset_navigation.attach(db,user,result,visible)
        if "Projects" in allowed:
            for rid,detail in tenancy.sql(db,"select id,project_details from records where kind='Projects' and project_details is not null"):
                if rid in visible:visible[rid]["project"]=detail
            if access.employee_role(user,rights) and "Edit" not in db.info["license"]["restrictions"]:
                for record in records:
                    if record["kind"]=="Projects":record["actions"].append("Status")
        for child,source in tenancy.sql(db,"select child,source from record_sources"):
            if child in visible and source in visible:visible[child]["source"]=source
        if user.role==asset_profiles.ADMIN:
            result['staff']=[dict(p,email='') for p in staff if p['role'] not in registers.PORTALS]
        result["mobile"]=None if user.role==asset_profiles.ADMIN else tenancy.mobile.access(db,user)
        result["selfService"]=tenancy.mobile.personal_access(db,user)
        result["supportAgent"]=tenancy.mobile.technician(db,user)
        result["personalAssets"]=bool(result["selfService"] and "IT assets" in db.info["enabled"] and "View" not in db.info["license"]["restrictions"] and tenancy.sql(db,"select 1 from mobile_grants where employee=:u and state='Active'",u=user.id).scalar())
        from . import asset_flow
        result["onboarding"]=bool(result["personalAssets"] and asset_flow.role(db,user) and asset_flow.policy(db).onboarding)
        result["attendancePolicy"]=tenancy.mobile.policy_manager(db,user)
        if result["employeePortalOnly"]:
            grant = tenancy.sql(db, "select features, permission_minutes from mobile_grants where employee=:u and state='Active'", u=user.id).first()
            result["employeeFeatures"] = grant.features if grant else []
            result["employeeHourlyPermission"] = bool(grant and grant.permission_minutes)
        result["personalPayroll"] = bool(
            result["selfService"]
            and "Payroll" in db.info["enabled"]
            and not {"Value", "View"}.intersection(db.info["license"]["restrictions"])
            and tenancy.sql(db, "select 1 from mobile_grants where employee=:u and state='Active'", u=user.id).scalar()
        )
        result["company"]=tenancy.public_brand(p)
        result["user"].update(user_accounts.own_profile(db, user.id))
        if user.role != tenancy.ADMIN:
            archived = set(tenancy.sql(db, "select id from employees where archived_at is not null").scalars())
            result["staff"] = [entry for entry in result["staff"] if entry["id"] not in archived]
        result["user"]["designation"] = people_settings.designation_name(db.info["company"], user.id)
    if user.role in ("MD",tenancy.ADMIN):
        result.update(roles=roles,departments=access.department_names(db),audit=[{"name":e.name,"action":a.action,"at":a.at}
            for a,e in db.execute(select(Audit,Employee).join(Employee).order_by(Audit.id.desc()).limit(100))])
    if user.role==tenancy.ADMIN:
        if db.info.get("tenant"):
            directory = user_accounts.directory(db)
            result["staff"] = [p for p in directory if not p["deletedAt"]]
            result["deletedStaff"] = [p for p in directory if p["deletedAt"]]
        else:
            result["staff"] = [profile(e) for e in db.scalars(select(Employee))]
        result["audit"]=[]
    if db.info.get("tenant") and user.role in ("MD",tenancy.ADMIN):
        result["roles"]=[*roles,*registers.PORTALS]
        for entry in result["staff"]:
            if entry["role"] in registers.PORTALS or entry["role"]=="Asset Manager":entry["active"]=enterprise.active(db,entry["id"])
    return result

class PortalStatus(BaseModel):
    active:bool

@app.put("/api/v1/portal/access/{uid}")
def portal_status(uid:int,data:PortalStatus,user=Depends(current),db=Depends(database)):
    enterprise.check(user.role=="MD" and db.info.get("tenant"))
    target=db.get(Employee,uid)
    enterprise.check(target and (target.role in registers.PORTALS or target.role=="Asset Manager"))
    enterprise.serialize_directory(db)
    user_accounts.require_current_employee(db, uid)
    m=db.get(enterprise.Membership,uid) or enterprise.Membership(employee=uid)
    m.active=data.active
    db.add(m)
    db.query(Login).filter(Login.employee==uid).delete()
    log(db,user,f"Portal access #{uid} active={data.active}")
    db.commit()
    return {"ok":True}

@app.post("/api/v1/employees")
def add_employee(data:Registration,user=Depends(current),db=Depends(database)):
    if user.role not in ("MD",tenancy.ADMIN):
        raise HTTPException(403,"Only the managing director can add accounts.")
    if user.role==tenancy.ADMIN and data.role=="MD" and db.scalar(select(Employee.id).where(Employee.role=="MD").limit(1)):
        raise HTTPException(403,"The existing MD must authorize further MD accounts.")
    tenancy.saas.quota(db,data.branch,employee=True)
    employee=register(db,data)
    log(db,user,f"Added employee {employee.id} as {employee.role}")
    db.commit()
    return profile(employee)

class ProjectFields(BaseModel):
    client: str = Field(default="",max_length=120)
    priority: str = Field(default="Medium",pattern="^(Low|Medium|High)$")
    start: date | None = None
    pipeline: str = Field(default="Plan",pattern="^(Plan|Design|Develop|Test|Handover)$")
    hours: int = Field(default=0,ge=0,le=100000)


class Entry(BaseModel):
    project: ProjectFields | None = None
    hardware: dict | None = None
    profile: asset_profiles.Profile | None = None
    asset: assets.Asset | None = None
    draw: assets.Draw | None = None
    source: int | None = None
    kind: str
    title: str = Field(min_length=1,max_length=160)
    owner: int
    stage: str
    amount: int = Field(default=0,ge=0,le=2000000000)
    due: date | None = None
    notes: str = Field(default="",max_length=3000)
    version: int = 0

@app.post("/api/v1/records")
@app.put("/api/v1/records/{record_id}")
def save(data:Entry,record_id:int|None=None,user=Depends(current),db=Depends(database)):
    result = save_entry(data, record_id, user, db)
    db.commit()
    return result


def save_entry(data, record_id, user, db, *, excel=False):
    if data.hardware is not None:
        enterprise.check(data.kind==assets.KIND and data.asset and db.info.get("tenant"))
    rights=access.effective(db,user)
    action="Create" if record_id is None else "Edit"
    if data.project is not None:
        enterprise.check(data.kind=="Projects" and db.info.get("tenant"),"Project details require a workspace project.",422)
        enterprise.check(not data.due or not data.project.start or data.due>=data.project.start,"Due date precedes start date.",422)
    def authorize(kind,owner):
        employee=db.scalar(scope(user,select(Employee).where(Employee.id==owner)))
        self_service_assignment = (
            employee and kind == assets.KIND and data.asset and data.asset.mode == "Device"
            and tenancy.mobile.personal_access(db, employee)
        )
        if (
            not employee or kind not in stages
            or not access.permits(rights,user,kind,action,employee)
            or not (self_service_assignment or (kind=="Projects" and db.info.get("tenant") and
                  access.employee_role(employee,access.raw_rights(db,employee)) and tenancy.mobile.personal_access(db,employee))
                  or access.allowed(db,employee,kind,"View"))
        ):
            raise HTTPException(403,"Insufficient permission for this record.")
        if not enterprise.active(db,owner):
            raise HTTPException(403,"Inactive owner.")
        for field,permission in (("amount","Value"),("notes","Notes")):
            if field in data.model_fields_set and not access.permits(rights,user,kind,permission,employee):
                raise HTTPException(403,"Field access denied.")

        if kind=="Leave requests" and user.department!="HR" and owner!=user.id and user.role!="MD":
            raise HTTPException(403,"You can only edit your own leave requests.")
        return employee
    target=authorize(data.kind,data.owner)
    if record_id is None and user.id!=data.owner:
        enterprise.check(access.permits(rights,user,data.kind,"Assign",target))
    if data.stage not in stages[data.kind] or not data.title.strip():
        raise HTTPException(422,"Check the title and stage.")
    if data.source is not None:
        enterprise.check(record_id is None and db.info.get("tenant"),"Source links can only be set on creation.",422)
        source=db.scalar(select(Record).where(Record.id==data.source).with_for_update())
        enterprise.check(source and source.kind in registers.SOURCES.get(data.kind,[]) and not db.get(access.Archived,source.id),"Source unavailable.",403)
        owner=db.scalar(scope(user,select(Employee).where(Employee.id==source.owner)))
        enterprise.check(owner and access.permits(rights,user,source.kind,"View",owner),"Source unavailable.",403)
    values=data.model_dump(exclude={"version","due","source","asset","draw","profile","hardware","project"})
    values.update(due=data.due.isoformat() if data.due else "",title=data.title.strip())
    if record_id is None:
        record=Record(**values,created=now())
        db.add(record)
        db.flush()
        record_id=record.id
        if data.source is not None:
            tenancy.sql(db,"insert into record_sources(child,source) values(:c,:s)",c=record_id,s=data.source)
        action="Created"
    else:
        row=db.scalar(select(Record).where(Record.id==record_id).with_for_update())
        if not row or row.kind!=data.kind:
            raise HTTPException(404,"Record unavailable.")
        enterprise.check(not db.get(access.Archived,record_id),"Restore the record first.",409)
        source=authorize(row.kind,row.owner)
        if row.owner!=data.owner:
            enterprise.check(all(access.permits(rights,user,row.kind,"Assign",o) for o in (source,target)))
        for field,permission in (("amount","Value"),("notes","Notes")):
            if field not in data.model_fields_set:values.pop(field,None)
        enterprise.check(not commercial.linked(db,row.id),"Edit this lead through Commercial cases.",409)
        enterprise.guard_edit(db,row)
        operations.protected(db,row.id)
        updated=db.execute(update(Record).where(Record.id==record_id,Record.version==data.version)
            .values(**values,version=Record.version+1))
        if not updated.rowcount:
            raise HTTPException(409,"This record changed. Refresh before editing again.")
        action="Updated"
    if data.project:
        tenancy.sql(db,"update records set project_details=cast(:v as jsonb) where id=:id",v=data.project.model_dump_json(),id=record_id)
    if data.kind==assets.KIND or data.asset or data.draw or data.profile:
        notes_allowed=access.permits(rights,user,data.kind,"Notes",target) and (
            action=="Created" or access.permits(rights,user,data.kind,"Notes",source))
        def asset_permission(field):
            return access.permits(rights,user,data.kind,field,target) and (action=="Created" or access.permits(rights,user,data.kind,field,source))
        if data.hardware is not None:
            enterprise.check(notes_allowed and asset_permission("Value"))
        assets.save_detail(db,user,data,record_id,action=="Created",notes_allowed,asset_permission("Value"),asset_permission("Assign"),excel)
    enterprise.track(db,record_id,user.id)
    log(db,user,f"{action} {data.kind} #{record_id} · {data.stage}")
    return {"id":record_id}

from . import enterprise, commercial, access, tenancy, operations
if tenancy.ENABLED:
    assets.migrate(engine)
    asset_profiles.migrate(engine)
    from . import hardware, hardware_books, asset_flow, business_mail
    asset_profiles.connect()
    from . import server_manager
    from . import handover
from . import record_import, menu_shortcuts, people_settings, employee_leave, employee_space, team_activity
from . import user_accounts

if tenancy.ENABLED:
    with engine.begin() as conn:
        conn.exec_driver_sql("alter table laya_shared.records add column if not exists project_details jsonb")


class ProjectStatus(tenancy.Strict):
    stage: str
    version: int = Field(ge=1)


@app.patch("/api/v1/projects/{rid}/status")
def update_project_status(rid:int,data:ProjectStatus,user=Depends(current),db=Depends(database)):
    rights=access.effective(db,user)
    enterprise.check(db.info.get("tenant") and access.employee_role(user,rights)
        and access.permits(rights,user,"Projects","View",user)
        and "Edit" not in db.info["license"]["restrictions"])
    row=db.scalar(select(Record).where(Record.id==rid,Record.kind=="Projects",Record.owner==user.id).with_for_update())
    enterprise.check(row and not db.get(access.Archived,rid),"Project unavailable.",403)
    enterprise.check(row.version==data.version,"Project changed. Refresh and try again.",409)
    enterprise.check(data.stage in stages["Projects"],"Invalid project status.",422)
    enterprise.guard_edit(db,row)
    operations.protected(db,rid)
    if data.stage=="Completed":
        enterprise.check(not tenancy.sql(db,"""select 1 from record_sources s join records r on s.child=r.id
            where s.source=:id and r.kind='Tasks' and r.stage<>'Done'
            and not exists(select 1 from archived_records where record=r.id)""",id=rid).first(),"Complete outstanding project tasks first.",409)
    log(db,user,f"Project #{rid}: {row.stage} to {data.stage}")
    row.stage=data.stage
    row.version+=1
    enterprise.track(db,rid,user.id)
    db.commit()
    return {"ok":True}


from fastapi.responses import FileResponse,JSONResponse
from fastapi.exceptions import RequestValidationError

@app.exception_handler(RequestValidationError)
async def invalid_payload(request,exc):
    return JSONResponse({"detail":"Check the required fields and formats."},status_code=422)

@app.get('/org/{code}/login')
def workspace_login(code:str):
    return FileResponse(static_dir/'index.html',headers={'Cache-Control':'no-store'})

static_dir=ROOT/os.getenv("CRM_BUILD","dist")
if static_dir.exists():
    app.mount("/", StaticFiles(directory=static_dir,html=True),name="frontend")
