"""Delegated permission profiles. A managed account never falls back on expiration."""
from datetime import date,datetime,timezone
import csv,io
from fastapi import Depends,Response,HTTPException,Request
from pydantic import BaseModel,Field,SecretStr
from sqlalchemy import Column, Integer, String, JSON, ForeignKey, select, delete, update
from argon2.exceptions import VerificationError
from .main import Base,Employee,Login,engine,app,current,database,stages,modules,roles,departments,hasher,now,log,scope
from .enterprise import check,commit,serialize_directory

SCOPES=["Own records","Own team","Own department","Own branch","Organization-wide"]
ACTIONS=["View","Create","Edit","Delete","Restore","Assign","Submit","Approve","Export","Value","Notes"]
EXTRA={"Commercial cases":["View","Create","Edit","Submit","Approve"],"Role management":["Configure"]}
CATALOG={**{kind:ACTIONS for kind in stages},**EXTRA}

class Department(Base):
    __tablename__="custom_departments"
    name=Column(String,primary_key=True)

class Profile(Base):
    __tablename__="access_profiles"
    id=Column(Integer,primary_key=True)
    code=Column(String,unique=True,nullable=False)
    version=Column(Integer,nullable=False)
    author=Column(ForeignKey("employees.id"),nullable=False)
    config=Column(JSON,nullable=False)

class Binding(Base):
    __tablename__="profile_assignments"
    employee=Column(ForeignKey("employees.id"),primary_key=True)
    version=Column(Integer,nullable=False)
    grants=Column(JSON,nullable=False)

class Change(Base):
    __tablename__="access_changes"
    id=Column(Integer,primary_key=True)
    actor=Column(ForeignKey("employees.id"),nullable=False)
    subject=Column(String,nullable=False,index=True)
    at=Column(String,nullable=False)
    before=Column(JSON)
    after=Column(JSON)

Base.metadata.create_all(engine)
def department_names(db):
    return list(dict.fromkeys(db.info.get("company",{}).get("departments",departments)+list(db.scalars(select(Department.name).order_by(Department.name)))))

def today():
    return datetime.now(timezone.utc).date().isoformat()

def valid(d):
    return (not d.get("start") or d["start"]<=today()) and (not d.get("end") or d["end"]>=today())

def maximum(user):
    return [4,4,3,2,1,0][roles.index(user.role)] if user.role in roles else 0

def base(user):
    return {kind:[a for a in CATALOG[kind] if (a!="Approve" or maximum(user)>0) and (a not in ("Delete","Restore","Export") or user.role=="MD")]
            for kind in [*modules(user),"Commercial cases"]}

def employee_role(user, rights):
    return user.role=="Team Member" and bool(rights) and rights[0][2].casefold()=="employee"


def effective(db,user):
    if user.role=="Company CRM Administrator":
        if not db.info.get("tenant"):return []
        rights=[(4,{"Projects":["View","Create","Edit","Assign","Delete","Restore","Export","Value","Notes"]},user.role)]
    else:
        rights=raw_rights(db,user)
    from .main import Record
    if db.info.get("tenant") and employee_role(user,rights):
        # An employee may read only their own assignments, even with multiple profiles.
        rights=[(level,{k:v for k,v in matrix.items() if k!="Projects"},name) for level,matrix,name in rights]
        if db.scalar(select(Record.id).where(Record.kind=="Projects",Record.owner==user.id,
                ~Record.id.in_(select(Archived.record))).limit(1)) is not None:
            rights.append((0,{"Projects":["View"]},"Project assignments"))
    if "enabled" not in db.info:
        from .registers import STAGES
        return [(level,{k:v for k,v in matrix.items() if k not in STAGES},name) for level,matrix,name in rights]
    deny=set(db.info.get("license",{}).get("restrictions",[]))
    def permitted(k,v):
        if k=="Role management":return v
        if "View" in deny or "View" not in v:return []
        if k=="Commercial cases" and "Leads" not in db.info["enabled"]:return []
        return [a for a in v if a not in deny]
    return [(level,{k:permitted(k,v) for k,v in matrix.items() if k in db.info["enabled"] or k=="Role management"},name) for level,matrix,name in rights]

def raw_rights(db,user):
    from .registers import PORTALS
    if user.role in PORTALS:return [(0,{k:["View"] for k in PORTALS[user.role]},user.role)]
    if user.role=="Asset Manager":
        actions=["View","Create","Edit","Delete","Restore","Assign","Export","Value","Notes"]
        return [(4,{"IT assets":actions},user.role)]
    binding=db.get(Binding,user.id)
    if user.role=="MD" or not binding:
        return [(maximum(user),base(user),user.role)]
    result=[]
    for grant in binding.grants:
        p=db.get(Profile,grant["id"])
        if not p or not valid(grant):continue
        cfg=p.config
        if not cfg["active"] or not valid(cfg):continue
        if cfg["branch"] and cfg["branch"]!=user.branch:continue
        if cfg["department"] and cfg["department"]!=user.department:continue
        result.append((min(maximum(user),cfg["scope"]),cfg["matrix"],cfg["name"]))
    return result

def fits(u,o,n):
    if n==4:return True
    if o.branch!=u.branch:return False
    if n==3:return True
    if o.department!=u.department:return False
    if n==2:return True
    return u.team==o.team if n==1 else u.id==o.id

def permits(rights,user,kind,action,owner=None):
    if kind.startswith("Commercial "):kind="Commercial cases"
    return any(action in matrix.get(kind,[]) and (owner is None or fits(user,owner,n))
               for n,matrix,_ in rights)

def allowed(db,user,kind,action,owner=None):
    return permits(effective(db,user),user,kind,action,owner)

def summary(rights):
    return {k:[a for a in actions if any(a in m.get(k,[]) for _,m,_ in rights)] for k,actions in CATALOG.items()}

def manager(db,u):
    return u.role=="MD" or (maximum(u)>=2 and allowed(db,u,"Role management","Configure"))

def record_change(db,u,target,old,new):
    db.add(Change(actor=u.id,subject=target,before=old,after=new,at=now()))
    log(db,u,"Access change · "+target)

def verify(db,u,password):
    check(manager(db,u))
    serialize_directory(db)
    import time
    from .main import attempts
    key=("confirm",u.id)
    recent=[t for t in attempts.get(key,[]) if time.time()-t<300]
    check(len(recent)<6,"Too many confirmation attempts. Retry later.",429)
    attempts[key]=recent+[time.time()]
    try:
        hasher.verify(u.password,password.get_secret_value())
    except VerificationError:
        raise HTTPException(403,"Confirm your current password.")
    attempts.pop(key,None)
    check(manager(db,u))

class Confirm(BaseModel):
    password:SecretStr

class Dept(Confirm):
    name:str=Field(min_length=1,max_length=80)

@app.post("/api/v1/access/departments")
def create_department(data:Dept,u=Depends(current),db=Depends(database)):
    check(u.role=="MD")
    verify(db,u,data.password)
    name=data.name.strip()
    check(name and name.casefold() not in {n.casefold() for n in department_names(db)},"Enter a unique department name.",422)
    db.add(Department(name=name))
    record_change(db,u,"Department "+name,None,{"name":name})
    commit(db)
    return {"ok":True}

class Window(BaseModel):
    start:date|None=None
    end:date|None=None

class Definition(Window):
    name:str=Field(min_length=1,max_length=80)
    code:str=Field(pattern=r"^[A-Z][A-Z0-9_]{1,39}$")
    description:str=Field(default="",max_length=500)
    scope:int=Field(ge=0,le=4)
    branch:str=""
    department:str=""
    active:bool=True
    matrix:dict[str,list[str]]

class SaveProfile(Confirm):
    config:Definition
    version:int=0

def window(d):
    check(not d.start or not d.end or d.start<=d.end,"Expiry must follow the start date.",422)

@app.post("/api/v1/access/profiles")
def save_profile(data:SaveProfile,u=Depends(current),db=Depends(database)):
    verify(db,u,data.password)
    c=data.config
    window(c)
    check(c.name.strip() and c.name.strip().casefold() not in {x.casefold() for x in roles},"Use a distinct role name.",422)
    check(c.department in ["",*department_names(db)],"Invalid department.",422)
    check(not c.branch or c.branch in branches(db),"Invalid branch.",422)
    rights=effective(db,u)
    check(c.scope<=maximum(u))
    if u.role!="MD":
        check(c.branch==u.branch and c.department==u.department and c.scope<=2,"Delegated roles stay in your branch and department.")
    for k,actions in c.matrix.items():
        check(k in CATALOG and set(actions)<=set(CATALOG[k]),"Unknown permission.",422)
        if not actions:continue
        if k=="Role management":check(u.role=="MD")
        else:
            check("View" in actions,"Select View for each enabled module.",422)
            if k in stages and any(a in actions for a in ("Submit","Approve")):
                check({"Value","Notes"}<=set(actions),"Review actions require Value and Notes access.",422)
            if "Approve" in actions or "Submit" in actions:check("View" in actions)
        if u.role!="MD":
            for a in actions:
                check(any(n>=c.scope and a in m.get(k,[]) for n,m,_ in rights),"This exceeds your delegated authority.")
    p=db.scalar(select(Profile).where(Profile.code==c.code))
    old=None
    if p:
        check(u.role=="MD","Only the MD may change an existing profile.")
        check(p.version==data.version,"Role changed. Reload or choose a new code.",409)
        old=p.config
        p.version+=1
        affected=[b.employee for b in db.scalars(select(Binding)) if any(g["id"]==p.id for g in b.grants)]
        db.execute(delete(Login).where(Login.employee.in_(affected)))
    else:
        check(data.version==0,"Cannot rename a code. Clone this role instead.",409)
        p=Profile(author=u.id,code=c.code,version=1)
        db.add(p)
    p.config=c.model_dump(mode="json")
    db.flush()
    record_change(db,u,"Role "+p.code,old,p.config)
    commit(db)
    return {"id":p.id}

class Grant(Window):
    id:int

class Assign(Confirm):
    grants:list[Grant]
    version:int
    legacy:bool=False

@app.put("/api/v1/access/users/{uid}")
def bind(uid:int,data:Assign,u=Depends(current),db=Depends(database)):
    check(u.role=="MD" and uid!=u.id)
    verify(db,u,data.password)
    target=db.get(Employee,uid)
    check(target and target.role in roles[1:],"MD accounts are protected.")
    b=db.get(Binding,uid)
    check(data.version==(b.version if b else 0),"Assignment changed. Refresh.",409)
    check(len({g.id for g in data.grants})==len(data.grants),"Duplicate assignment.",422)
    for g in data.grants:
        window(g)
        p=db.get(Profile,g.id)
        check(p and p.config["active"],"Select active roles.",422)
        cfg=p.config
        check(cfg["department"] in ("",target.department) and cfg["branch"] in ("",target.branch),"Role restrictions conflict with this employee.",422)
        if cfg["matrix"].get("Role management"):check(maximum(target)>=2,"Delegation requires Manager or higher.",422)
    old=b.grants if b else None
    updated=[x.model_dump(mode="json") for x in data.grants]
    if data.legacy:
        check(not updated,"Remove custom roles first.",422)
        if b:db.delete(b)
        updated=None
    else:
        b=b or Binding(employee=uid)
        b.grants=updated
        b.version=data.version+1
        db.add(b)
    db.execute(delete(Login).where(Login.employee==uid))
    record_change(db,u,f"Employee #{uid}",old,updated)
    commit(db)
    return {"ok":True}

def branches(db):
    from .enterprise import units
    return sorted({r[0] for r in units(db)})

@app.get("/api/v1/access")
def panel(u=Depends(current),db=Depends(database)):
    check(manager(db,u))
    md=u.role=="MD"
    profiles=[dict(id=p.id,version=p.version,author=p.author,**p.config) for p in db.scalars(select(Profile).order_by(Profile.code)) if md or p.author==u.id]
    users=[]
    if md:
        for e in db.scalars(select(Employee).order_by(Employee.name)):
            b=db.get(Binding,e.id)
            users.append(dict(id=e.id,name=e.name,role=e.role,branch=e.branch,department=e.department,version=b.version if b else 0,grants=b.grants if b else []))
    changes=[dict(subject=h.subject,at=h.at,actor=h.actor,before=h.before,after=h.after)
        for h in db.scalars(select(Change).order_by(Change.id.desc())) if md or h.actor==u.id]
    return dict(profiles=profiles,users=users,changes=changes,scopes=SCOPES[:5 if md else 3],catalog=CATALOG,
        departments=department_names(db) if md else [u.department],branches=branches(db) if md else [u.branch],
        limits={k:{a:max([n for n,m,_ in effective(db,u) if a in m.get(k,[])]+[-1]) for a in actions} for k,actions in CATALOG.items()} if not md else {})

@app.get("/api/v1/access/users/{uid}")
def simulate(uid:int,u=Depends(current),db=Depends(database)):
    check(u.role=="MD")
    target=db.get(Employee,uid)
    check(target,"Employee unavailable.",404)
    from .enterprise import active
    rights=effective(db,target) if active(db,uid) else []
    return [{"name":name,"scope":SCOPES[n],"matrix":m} for n,m,name in rights]

def attachment(title,cols,rows,excel=False,summary=None,asset_report=None):
    def safe(v):
        return "'"+v if isinstance(v,str) and v.lstrip().startswith(("=","+","-","@")) else v
    if excel:
        from openpyxl import Workbook
        from openpyxl.styles import Font,PatternFill
        from openpyxl.utils import get_column_letter
        book=Workbook()
        sheet=book.active
        sheet.title=title[:31]
        sheet.freeze_panes='A2'
        sheet.append(cols)
        for idx,cell in enumerate(sheet[1],1):
            cell.font=Font(bold=True,color='FFFFFF')
            cell.fill=PatternFill('solid',fgColor='182953')
            sheet.column_dimensions[get_column_letter(idx)].width=32 if idx==2 else 20
        for row in rows:sheet.append([safe(v) for v in row])
        sheet.auto_filter.ref=sheet.dimensions
        if summary:
            report=book.create_sheet("Summary")
            report.freeze_panes="D2"
            report.append(summary[0])
            for i,cell in enumerate(report[1],1):
                cell.font=Font(bold=True,color="FFFFFF")
                cell.fill=PatternFill("solid",fgColor="182953")
                report.column_dimensions[get_column_letter(i)].width=36 if i==3 else 20
            for row in summary[1]:report.append([safe(v) for v in row])
            report.auto_filter.ref=report.dimensions
        if asset_report:
            from .asset_reports import format_book
            format_book(book, **asset_report)
        buf=io.BytesIO()
        book.save(buf)
        mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        ext='xlsx'
    else:
        buf=io.StringIO()
        writer=csv.writer(buf)
        writer.writerow(cols)
        for row in rows:writer.writerow([safe(v) for v in row])
        mime='text/csv'
        ext='csv'
    return Response(buf.getvalue(),media_type=mime,headers={"Content-Disposition":f'attachment; filename="{title}.{ext}"'})

@app.get("/api/v1/export/{kind}")
def export(kind:str,user=Depends(current),db=Depends(database),excel:bool=False):
    from .main import workspace
    check(kind in stages and allowed(db,user,kind,"Export"))
    cols=["id","title","stage","branch","person","due","amount","notes"]
    records=workspace(user,db)["records"]
    summary=None
    if kind=="IT assets":
        from .assets import export_rows
        cols,rows,summary=export_rows(records)
    else:
        rows=([row.get(k,"") for k in cols] for row in records
              if row["kind"]==kind and "Export" in row["actions"])
    options=None
    if kind=="IT assets" and excel:
        options=dict(company=db.info.get("company",{}).get("profile",{}).get("display","Inventory"))
    result=attachment(kind if excel else "records",cols,rows,excel,summary,options)
    log(db,user,"Exported "+kind)
    db.commit()
    return result


class AssetExport(BaseModel):
    ids:list[int]=Field(min_length=1,max_length=50000)
    view:str
    excel:bool=True


@app.post("/api/v1/assets/reports/export")
def export_assets(data:AssetExport,user=Depends(current),db=Depends(database)):
    from .main import workspace
    from .asset_reports import report_rows, VIEWS
    check(db.info.get("tenant") and allowed(db,user,"IT assets","Export"))
    check(data.view in VIEWS,"Unknown report.",422)
    wanted=set(data.ids)
    records=[r for r in workspace(user,db)["records"]
             if r["kind"]=="IT assets" and r["id"] in wanted and "Export" in r["actions"]]
    check(len(records)==len(wanted))
    cols,rows,summary=report_rows(records,data.view)
    options=dict(company=db.info["company"]["profile"]["display"],view=data.view)
    result=attachment("Asset register",cols,rows,data.excel,summary,options)
    log(db,user,f"Exported {data.view} asset report ({len(records)} records)")
    db.commit()
    return result

class Archived(Base):
    __tablename__="archived_records"
    record=Column(ForeignKey("records.id"),primary_key=True)
    actor=Column(ForeignKey("employees.id"),nullable=False)
    at=Column(String,nullable=False)

Archived.__table__.create(engine,checkfirst=True)

class Version(BaseModel):
    version:int

class AssetVersion(Version):
    id:int

class AssetSelection(BaseModel):
    records:list[AssetVersion]=Field(min_length=1,max_length=1000)

@app.post("/api/v1/assets/bulk/archive")
def archive_assets(data:AssetSelection,user=Depends(current),db=Depends(database)):
    check(db.info.get("tenant") and allowed(db,user,"IT assets","Delete"))
    check(len({r.id for r in data.records})==len(data.records),"Select each asset once.",422)
    # Lock rows in a stable order. No changes are committed if any one is stale or protected.
    for item in sorted(data.records,key=lambda r:r.id):
        change_archive(db,user,item.id,item.version,False,assets_only=True)
    commit(db)
    return {"archived":len(data.records)}

@app.post("/api/v1/records/{rid}/archive")
@app.post("/api/v1/records/{rid}/restore")
def archive(rid:int,data:Version,request:Request,user=Depends(current),db=Depends(database)):
    change_archive(db,user,rid,data.version,request.url.path.endswith("/restore"))
    commit(db)
    return {"ok":True}

def change_archive(db,user,rid,version,restore,assets_only=False):
    from .main import Record
    from .commercial import Case,linked
    from .enterprise import guard_edit
    action="Restore" if restore else "Delete"
    row=db.scalar(select(Record).where(Record.id==rid).with_for_update())
    check(row and (not assets_only or row.kind=="IT assets"))
    owner=db.get(Employee,row.owner)
    check(allowed(db,user,row.kind,action,owner))
    check(row.kind!="Leave requests" or user.department=="HR" or user.id==owner.id or user.role=="MD")
    check(not linked(db,rid) and not db.scalar(select(Case.id).where(Case.customer==rid).limit(1)),"Commercial case references must remain available.",409)
    guard_edit(db,row)
    from .operations import protected
    if not restore and db.info.get("tenant") and row.kind=="IT assets":
        from .asset_navigation import reserved
        check(not reserved(db,rid),"Release the reservation before archiving.",409)
    if not restore:protected(db,rid)
    existing=db.get(Archived,rid)
    check(row.version==version and bool(existing)==restore,"Record changed. Refresh.",409)
    if restore:db.delete(existing)
    else:db.add(Archived(record=rid,actor=user.id,at=now()))
    row.version+=1
    log(db,user,("Restored" if restore else "Archived")+f" {row.kind} #{rid}")

@app.get("/api/v1/archive")
def archived(user=Depends(current),db=Depends(database)):
    from .main import Record
    rights=effective(db,user)
    tags={}
    purge=False
    if db.info.get("tenant"):
        from .asset_flow import can_purge
        purge=can_purge(db,user)
    if db.info.get("tenant") and allowed(db,user,"IT assets","Restore"):
        from .tenancy import sql
        tags=dict(sql(db,"""select id,asset->>'tag' from records
            where kind='IT assets' and id in (select record from archived_records)""").all())
    return [dict(id=r.id,title=r.title,kind=r.kind,version=r.version,at=a.at,tag=tags.get(r.id),canPurge=bool(purge and tags.get(r.id)))
        for r,o,a in db.execute(select(Record,Employee,Archived).join(Employee,Employee.id==Record.owner).join(Archived,Archived.record==Record.id))
        if permits(rights,user,r.kind,"Restore",o) and (r.kind!="Leave requests" or user.department=="HR" or user.id==o.id or user.role=="MD")]

