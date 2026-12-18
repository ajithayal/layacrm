"""Internal handoffs. No order, payment or message is sent to external systems."""
from datetime import date
from fastapi import Depends
from sqlalchemy import Column, Integer, String, JSON, ForeignKey, UniqueConstraint, select, update
from pydantic import BaseModel, Field
from .main import app, Base, Employee, Record, engine, current, database, now, log, scope
from . import access
from .enterprise import review_allowed, Review, check, track, active, intact, commit, guard_edit, valid_reviewer, reviewers

# A step records evidence for the named action and assigns the following action.
steps=[
 ("Sales lead","Sales",{"Source":"text","Next contact":"date","Estimated value":"money"}),
 ("Technical requirement","Support",{"Site":"text","Scope":"text","Dependencies":"text"}),
 ("BOM","Support",{"Items":"items"}),
 ("Vendor RFQ","Purchase",{"RFQ reference":"text","Response deadline":"date","Vendors":"text"}),
 ("Price comparison","Purchase",{"Offers":"offers","Selection reason":"text"}),
 ("Quotation","Sales",{"Quote reference":"text","Gross quote":"money","Valid until":"date","Terms":"text"}),
 ("Customer PO","Sales",{"Customer PO reference":"text","PO amount":"money","Order reference":"text"}),
 ("Purchase requisition","Purchase",{"Cost center":"text","Budget":"money","Stock check":"text","Justification":"text"}),
 ("Purchase order","Purchase",{"PO reference":"text","Approved terms":"text"}),
 ("Store inward","Store",{"GRN reference":"text","Received units":"number"}),
 ("Quality check","Store",{"Inspection reference":"text","Accepted units":"number"}),
 ("Material dispatch","Store",{"Dispatch reference":"text","Dispatched units":"number"}),
 ("OT implementation","Operations",{"Installation report":"text","Completion date":"date"}),
 ("Support verification","Support",{"Verification report":"text"}),
 ("Customer sign-off","Sales",{"Acceptance reference":"text","Signed on":"date"}),
 ("Invoice","Accounts",{"Invoice reference":"text","Invoice total":"money","Due date":"date"}),
 ("Payment collection","Accounts",{"Receipt reference":"text","Collected":"money"}),
 ("Warranty / AMC","Support",{"Contract reference":"text","Coverage end":"date"}),
 ("Project closure","Operations",{"Closure report":"text"}),
]
gates={6:"Commercial quotation",8:"Commercial purchase"}
class Case(Base):
    __tablename__="commercial_cases"
    id=Column(Integer,primary_key=True)
    customer=Column(ForeignKey("records.id"),nullable=False)
    lead=Column(ForeignKey("records.id"),nullable=False,unique=True)
    branch=Column(String,nullable=False)
    owner=Column(ForeignKey("employees.id"),nullable=False)
    step=Column(Integer,nullable=False,default=0)
    version=Column(Integer,nullable=False,default=1)
    due=Column(String,nullable=False)

class Handoff(Base):
    __tablename__="handoffs"
    id=Column(Integer,primary_key=True)
    case=Column(ForeignKey("commercial_cases.id"),nullable=False,index=True)
    version=Column(Integer,nullable=False)
    action=Column(String,nullable=False)
    actor=Column(ForeignKey("employees.id"),nullable=False)
    recipient=Column(ForeignKey("employees.id"),nullable=False)
    data=Column(JSON,nullable=False)
    at=Column(String,nullable=False)
    due=Column(String,nullable=False)
    __table_args__=(UniqueConstraint("case","version"),)

Base.metadata.create_all(engine)

class Enquiry(BaseModel):
    customer:int
    title:str=Field(max_length=150,min_length=1)
    due:date

class Move(BaseModel):
    version:int
    recipient:int
    due:date
    data:dict
    revise:bool=False

def linked(db,rid):
    return db.scalar(select(Case).where(Case.lead==rid))

def events(db,c):
    return list(db.scalars(select(Handoff).where(Handoff.case==c.id).order_by(Handoff.version)))

def previous(history,index):
    return next(h.data for h in reversed(history) if h.action==steps[index][0])

def gate(db,c,row):
    if c.step in gates:
        return db.scalar(select(Review).where(Review.record==row.id,Review.revision==row.version))

def can_release(db,r):
    return bool(r and r.status=="Approved" and intact(db,r) and
                all(review_allowed(db,db.get(Employee,i),r.snapshot["kind"],db.get(Employee,r.requester)) for i in reviewers(r.snapshot["levels"])))

def visible(db,u,c):
    if u.role in ("MD","CEO"):return True
    if u.branch!=c.branch:return False
    return u.role=="Management" or u.id==c.owner or bool(db.scalar(select(Handoff.id).where(
        Handoff.case==c.id,Handoff.actor==u.id).limit(1)))

def owner_options(db,c,step):
    if step>=len(steps):return []
    return [dict(id=p.id,name=p.name,team=p.team) for p in db.scalars(select(Employee).where(
        Employee.branch==c.branch,Employee.department==steps[step][1]).order_by(Employee.name)) if active(db,p.id) and access.allowed(db,p,"Commercial cases","Edit")]

@app.post("/api/v1/cases")
def create(data:Enquiry,user=Depends(current),db=Depends(database)):
    check(user.department=="Sales" and access.allowed(db,user,"Commercial cases","Create") and access.allowed(db,user,"Leads","Create") and access.allowed(db,user,"Leads","Value"))
    cust=db.scalar(scope(user,select(Record).join(Employee,Employee.id==Record.owner).where(
        Record.kind=="Customers",Record.id==data.customer,Record.stage=="Active",Employee.branch==user.branch)))
    check(cust and not db.get(access.Archived,cust.id) and access.allowed(db,user,"Customers","View",db.get(Employee,cust.owner)))
    check(cust and data.title.strip(),"Choose an active customer in your branch and enter an enquiry.",422)
    lead=Record(kind="Leads",title=data.title.strip(),owner=user.id,stage="New",created=now(),due=str(data.due))
    db.add(lead);db.flush()
    track(db,lead.id,user.id)
    c=Case(lead=lead.id,customer=cust.id,owner=user.id,branch=user.branch,due=lead.due)
    db.add(c);db.flush()
    db.add(Handoff(case=c.id,version=1,actor=user.id,recipient=user.id,action="Customer enquiry",
        data={"Customer":cust.title,"Enquiry":lead.title},at=now(),due=c.due))
    log(db,user,f"Opened case LC-{c.id} from customer #{cust.id}")
    commit(db)
    return {"id":c.id}

@app.get("/api/v1/cases")
def cases(user=Depends(current),db=Depends(database)):
    check(access.allowed(db,user,"Commercial cases","View"))
    result=[]
    for c in db.scalars(select(Case).order_by(Case.id.desc())):
        if not visible(db,user,c) or (db.get(access.Binding,user.id) and not access.allowed(db,user,"Commercial cases","View",db.get(Employee,c.owner))):continue
        row=db.get(Record,c.lead)
        history=events(db,c)
        review=gate(db,c,row)
        released=can_release(db,review)
        if c.step==6 and date.fromisoformat(previous(history,5)["Valid until"])<date.today():
            released=False
        mine=user.id==c.owner and c.step<len(steps)
        # Only commercial participants and executives see pricing evidence.
        financial=user.department in ("Sales","Purchase","Accounts") or user.role in ("MD","CEO")
        timeline=[]
        for h in history:
            hidden=h.action in {steps[i][0] for i in (0,3,4,5,6,7,8,15,16)} and not financial
            timeline.append(dict(action=h.action,at=h.at,actor=db.get(Employee,h.actor).name,
                recipient=db.get(Employee,h.recipient).name,due=h.due,data={} if hidden else h.data))
        result.append(dict(id=c.id,title=row.title,customer=history[0].data["Customer"],lead=c.lead,
            branch=c.branch,owner=db.get(Employee,c.owner).name,step=c.step,version=c.version,due=c.due,
            leadVersion=row.version,mine=mine,events=timeline,gate=gates.get(c.step),review=review.status if review else None,
            recovery=owner_options(db,c,c.step) if user.role=="MD" and not active(db,c.owner) else [],
            released=released,choices=owner_options(db,c,c.step+1) if mine else []))
    return {"cases":result,"steps":steps}

def positive(x):
    check(type(x)==int and 0<x<=2000000000,"Use positive whole numbers.",422)
    return x

def string(x):
    check(isinstance(x,str) and x.strip() and len(x)<=500,"Enter a value up to 500 characters.",422)
    return x.strip()

def validate(fields,values):
    check(set(fields)==set(values),"Complete the required evidence for this step.",422)
    for key,t in fields.items():
        v=values[key]
        if t in ("money","number"):positive(v)
        elif t=="date":
            try:date.fromisoformat(string(v))
            except ValueError:check(False,"Invalid date.",422)
        elif t in ("items","offers"):
            check(isinstance(v,list) and 0<len(v)<=200,"Add 1 to 200 lines.",422)
            names=set()
            for line in v:
                check(type(line)==dict and set(line)=={"name","value","detail","selected"} and type(line["selected"])==bool,"Invalid line.",422)
                name=string(line["name"]).casefold()
                check(name not in names,"Duplicate item or vendor.",422)
                names.add(name)
                positive(line["value"]);string(line["detail"])
            if t=="offers":check(len(v)>=2 and sum(x["selected"] for x in v)==1,"Compare two or more offers and select one.",422)
        else:string(v)

def total(history,index,key):
    return sum(h.data[key] for h in history if h.action==steps[index][0])

@app.post("/api/v1/cases/{cid}/advance")
def advance(cid:int,data:Move,user=Depends(current),db=Depends(database)):
    c=db.scalar(select(Case).where(Case.id==cid).with_for_update())
    check(access.allowed(db,user,"Commercial cases","Edit"))
    check(c and c.owner==user.id and c.branch==user.branch and c.step<len(steps))
    check(c.version==data.version,"Case changed. Refresh before proceeding.",409)
    row=db.scalar(select(Record).where(Record.id==c.lead).with_for_update())
    guard_edit(db,row)
    index=c.step
    review=gate(db,c,row)
    if data.revise:
        check(index in gates and review and review.status in ("Returned","Rejected","Withdrawn","Approved"),"Only returned, withdrawn or rejected requests can be revised.",409)
        index-=1
    elif index in gates:
        check(can_release(db,review),"Current approval required before release.",409)
    action,department,fields=steps[index]
    check(user.department==department)
    details=data.data
    validate(fields,details)
    history=events(db,c)
    next_step=index+1
    if index==0:
        row.amount=details["Estimated value"]
        row.stage="Qualified"
    if index==5:
        check(date.fromisoformat(details["Valid until"])>=date.today(),"Quote has expired.",422)
        row.amount=details["Gross quote"]
        row.stage="Proposal"
    if index==6:
        check(details["PO amount"]==row.amount and date.fromisoformat(previous(history,5)["Valid until"])>=date.today(),
            "Customer PO must match a valid approved quote.",409)
        row.stage="Won"
    if index==7:
        selected=next(o for o in previous(history,4)["Offers"] if o["selected"])
        check(selected["value"]<=details["Budget"],"Selected vendor exceeds budget.",409)
    if index in (9,10,11,16):
        key={9:"Received units",10:"Accepted units",11:"Dispatched units",16:"Collected"}[index]
        limit=row.amount if index==16 else sum(v["value"] for v in previous(history,2)["Items"])
        done=total(history,index,key)+details[key]
        check(done<=limit,"Quantity or receipt exceeds the remaining balance.",409)
        ref=next(iter(fields))
        check(all(h.data.get(ref)!=details[ref] for h in history),"Reference already used.",409)
        if done<limit:next_step=index
    if index==15:check(details["Invoice total"]==row.amount,"Invoice total must match the PO.",409)
    if next_step in gates or next_step==index or next_step>=len(steps):
        recipient=user.id
    else:
        check(data.recipient in [p["id"] for p in owner_options(db,c,next_step)],"Select an active next owner in the required department and branch.",422)
        recipient=data.recipient
    # Preserve sales ownership and value. Handoff ownership lives on the case.
    row.due=str(data.due) if next_step<len(steps) else ""
    row.version+=1
    track(db,row.id,user.id)
    changed=db.execute(update(Case).where(Case.id==cid,Case.version==data.version)
        .values(version=data.version+1,step=next_step,owner=recipient,due=row.due))
    check(changed.rowcount==1,"Concurrent update.",409)
    db.add(Handoff(case=cid,version=data.version+1,actor=user.id,recipient=recipient,action=action,data=details,at=now(),due=row.due))
    log(db,user,f"LC-{cid} · {action} → employee #{recipient}")
    commit(db)
    return {"step":next_step}


class Recovery(BaseModel):
    recipient:int
    version:int

@app.post("/api/v1/cases/{cid}/recover")
def recover(cid:int,data:Recovery,user=Depends(current),db=Depends(database)):
    check(user.role=="MD")
    c=db.scalar(select(Case).where(Case.id==cid).with_for_update())
    check(c and c.version==data.version and not active(db,c.owner),"No suspended case owner to replace.",409)
    check(data.recipient in [p["id"] for p in owner_options(db,c,c.step)])
    row=db.scalar(select(Record).where(Record.id==c.lead).with_for_update())
    guard_edit(db,row)
    c.version+=1
    if row.owner==c.owner:row.owner=data.recipient
    row.version+=1
    c.owner=data.recipient
    db.add(Handoff(case=cid,version=c.version,actor=user.id,recipient=data.recipient,action="Owner replaced",data={},at=now(),due=c.due))
    log(db,user,f"Reassigned LC-{cid} to #{data.recipient} following suspension")
    commit(db)
    return {"ok":True}
