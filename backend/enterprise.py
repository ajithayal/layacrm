"""Additive organization and review tables. Loaded after the original API models."""
from datetime import date
from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, Column, ForeignKey, Integer, String, JSON, UniqueConstraint, select, delete, update
from sqlalchemy.exc import IntegrityError
from .main import (app, Base, Employee, Login, Record, SetupLock, current, database,
                   roles, departments, stages, engine, log, now, profile, register, Registration)

class Unit(Base):
    __tablename__ = "org_units"
    id = Column(Integer, primary_key=True)
    branch = Column(String, nullable=False)
    department = Column(String, nullable=False)
    team = Column(String, nullable=False)
    __table_args__ = (UniqueConstraint("branch", "department", "team"),)

class Membership(Base):
    __tablename__ = "memberships"
    employee = Column(ForeignKey("employees.id"), primary_key=True)
    manager = Column(ForeignKey("employees.id"))
    admin = Column(Boolean, nullable=False, default=False)
    active = Column(Boolean, nullable=False, default=True)
    employment = Column(String, default="Unspecified")
    joined = Column(String, default="")

class Policy(Base):
    __tablename__ = "review_policies"
    id = Column(Integer, primary_key=True)
    kind = Column(String, nullable=False)
    branch = Column(String, nullable=False)
    department = Column(String, nullable=False)
    minimum = Column(Integer, nullable=False)
    maximum = Column(Integer, nullable=False)
    priority = Column(Integer, nullable=False)
    levels = Column(JSON, nullable=False)
    enabled = Column(Boolean, nullable=False, default=True)
    author = Column(ForeignKey("employees.id"), nullable=False)

class Review(Base):
    __tablename__ = "reviews"
    id = Column(Integer, primary_key=True)
    record = Column(ForeignKey("records.id"), nullable=False, index=True)
    revision = Column(Integer, nullable=False)
    policy = Column(ForeignKey("review_policies.id"), nullable=False)
    requester = Column(ForeignKey("employees.id"), nullable=False)
    snapshot = Column(JSON, nullable=False)
    step = Column(Integer, nullable=False, default=0)
    status = Column(String, nullable=False, default="Pending")
    submitted = Column(String, nullable=False)
    version = Column(Integer, nullable=False, default=1)
    __table_args__ = (UniqueConstraint("record","revision"),)

class Decision(Base):
    __tablename__ = "review_events"
    id = Column(Integer, primary_key=True)
    review = Column(ForeignKey("reviews.id"), nullable=False, index=True)
    actor = Column(ForeignKey("employees.id"), nullable=False)
    role = Column(String, nullable=False)
    reason = Column(String, nullable=False)
    outcome = Column(String, nullable=False)
    at = Column(String, nullable=False)
    step = Column(Integer, nullable=False)
    __table_args__ = (UniqueConstraint("review","actor","outcome"),)

Base.metadata.create_all(engine)

def check(condition, message="Access denied.", code=403):
    if not condition:
        raise HTTPException(code, message)

def active(db, uid):
    member = db.get(Membership, uid)
    return not member or member.active

def technical(db, user):
    member = db.get(Membership, user.id)
    return bool(member and member.active and member.admin)

def directory(db, user):
    check(user.role == "MD" or technical(db,user))

def commit(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Duplicate or concurrent change. Refresh and try again.")

def units(db):
    return sorted(set(db.execute(select(Unit.branch,Unit.department,Unit.team)).tuples().all())
                  | set(db.execute(select(Employee.branch,Employee.department,Employee.team)).tuples().all()))

@app.get("/api/v1/organization")
def organization(user=Depends(current), db=Depends(database)):
    directory(db,user)
    people = []
    for e,m in db.execute(select(Employee,Membership).outerjoin(Membership,Employee.id==Membership.employee).order_by(Employee.name)):
        people.append(dict(**profile(e), active=m.active if m else True,
            manager=m.manager if m else None, admin=m.admin if m else False,
            employment=m.employment if m else "Unspecified",joined=m.joined if m else ""))
    return dict(people=people,units=[list(u) for u in units(db)],departments=access.department_names(db),roles=roles)

class UnitInput(BaseModel):
    branch: str = Field(max_length=80)
    department: str
    team: str = Field(max_length=80)

@app.post("/api/v1/organization/units")
def add_unit(data:UnitInput,user=Depends(current),db=Depends(database)):
    directory(db,user)
    b,d,t = data.branch.strip(), data.department, data.team.strip()
    check(b and t and d in access.department_names(db),"Select a department, branch and team.",422)
    check((b,d,t) not in units(db),"Team already exists.",409)
    from .saas import quota
    quota(db,b)
    db.add(Unit(branch=b,department=d,team=t))
    log(db,user,f"Added team {b} / {d} / {t}")
    commit(db)
    return {"ok":True}

class Assignment(BaseModel):
    role:str
    unit:tuple[str,str,str]
    manager:int|None=None
    admin:bool=False
    active:bool=True
    employment:str=Field(max_length=60)
    joined:date|None=None

def serialize_directory(db):
    # Serializes hierarchy changes even for installations predating setup locks.
    db.execute(select(Employee.id).order_by(Employee.id).limit(1).with_for_update())

@app.put("/api/v1/organization/{uid}")
def assign(uid:int,data:Assignment,user=Depends(current),db=Depends(database)):
    check(user.role=="MD" and uid!=user.id,"Only another MD may change access.")
    serialize_directory(db)
    if db.info.get("tenant"):
        from .user_accounts import require_current_employee
        require_current_employee(db, uid)
    e=db.get(Employee,uid)
    check(uid!=db.scalar(select(Employee.id).where(Employee.role=="MD").order_by(Employee.id).limit(1)),"Primary MD is protected.")
    check(e and e.role in roles and data.role in roles and data.unit in units(db),"Invalid account, role or team.",422)
    seen={uid}
    parent=data.manager
    while parent is not None:
        check(parent not in seen and db.get(Employee,parent) and db.get(Employee,parent).role not in ("Vendor","Customer") and active(db,parent),"Invalid or circular reporting line.",422)
        seen.add(parent)
        m=db.get(Membership,parent)
        parent=m.manager if m else None
    from .commercial import Case,steps
    if data.unit!=(e.branch,e.department,e.team):
        check(not db.scalar(select(Case.id).where(Case.owner==uid,Case.step<len(steps)).limit(1)),
              "Complete or hand off the active commercial case first.",409)
    if not data.active:
        check(not db.scalar(select(Membership.employee).where(Membership.manager==uid,Membership.active==True)),
              "Reassign active reports first.",409)
    m=db.get(Membership,uid) or Membership(employee=uid)
    # Preserve teams even when their last member moves.
    old=(e.branch,e.department,e.team)
    if old!=data.unit:
        check(not db.scalar(select(Record.id).where(Record.owner==uid).limit(1)),
              "Reassign owned records before moving this employee to another team.",409)
    if not db.scalar(select(Unit.id).where(Unit.branch==e.branch,Unit.department==e.department,Unit.team==e.team)):
        db.add(Unit(branch=e.branch,department=e.department,team=e.team))
    before=(e.role,old,m.manager,m.admin,m.active)
    e.role=data.role
    e.branch,e.department,e.team=data.unit
    m.manager,m.active,m.admin=data.manager,data.active,data.admin
    m.employment,m.joined=data.employment,str(data.joined or "")
    db.add(m)
    db.execute(delete(Login).where(Login.employee==uid))
    log(db,user,f"Employee #{uid} {before} → {(e.role,data.unit,m.manager,m.admin,m.active)}")
    commit(db)
    return {"ok":True}

class Rule(BaseModel):
    kind:str
    branch:str=""
    department:str=""
    minimum:int=Field(ge=0,le=2000000000)
    maximum:int=Field(ge=0,le=2000000000)
    priority:int=Field(ge=0,le=999)
    levels:list[list[int]]=Field(min_length=1)

def reviewers(levels):
    return [uid for level in levels for uid in level]

def valid_reviewer(db, uid):
    e=db.get(Employee,uid)
    return e and active(db,uid) and e.role in roles[:5]

@app.post("/api/v1/policies")
def policy(data:Rule,user=Depends(current),db=Depends(database)):
    check(user.role=="MD")
    serialize_directory(db)
    ids=reviewers(data.levels)
    from .commercial import gates
    check((data.kind in stages or data.kind in gates.values()) and data.minimum<=data.maximum and
          data.department in ["",*access.department_names(db)] and (not data.branch or data.branch in {u[0] for u in units(db)}),
          "Invalid scope or amount range.",422)
    check(all(data.levels) and len(set(ids))==len(ids) and all(valid_reviewer(db,i) for i in ids),
          "Select distinct active reviewers at every level. Team members cannot approve.",422)
    for other in db.scalars(select(Policy).where(Policy.enabled==True,Policy.kind==data.kind,Policy.priority==data.priority)):
        if (not other.branch or not data.branch or other.branch==data.branch) and (
            not other.department or not data.department or data.department==other.department):
            check(data.maximum<other.minimum or data.minimum>other.maximum,"Overlapping policy. Change priority or range.",409)
    p=Policy(**data.model_dump(),author=user.id)
    db.add(p)
    db.flush()
    log(db,user,f"Published review policy #{p.id} for {p.kind}")
    commit(db)
    return {"id":p.id}

@app.post("/api/v1/policies/{pid}/retire")
def retire(pid:int,user=Depends(current),db=Depends(database)):
    check(user.role=="MD")
    serialize_directory(db)
    p=db.get(Policy,pid)
    check(p and p.enabled,"Policy unavailable.",404)
    p.enabled=False
    log(db,user,f"Retired policy #{pid} for new submissions")
    commit(db)
    return {"ok":True}


class Contributor(Base):
    __tablename__="record_contributors"
    record=Column(ForeignKey("records.id"),primary_key=True)
    actor=Column(ForeignKey("employees.id"),primary_key=True)

Contributor.__table__.create(engine,checkfirst=True)

def track(db,rid,actor):
    if not db.get(Contributor,(rid,actor)):
        db.add(Contributor(record=rid,actor=actor))

def guard_edit(db,row):
    check(not db.scalar(select(Review.id).where(Review.record==row.id,Review.status=="Pending")),
          "Withdraw the pending review before editing.",409)

class Submit(BaseModel):
    version:int

@app.post("/api/v1/records/{rid}/submit")
def submit(rid:int,data:Submit,user=Depends(current),db=Depends(database)):
    from .main import modules
    row=db.scalar(select(Record).where(Record.id==rid).with_for_update())
    from .commercial import linked, gates, events as history_for, previous, steps
    case=linked(db,rid)
    check(row and not db.get(access.Archived,rid))
    kind,amount,notes=row.kind,row.amount,row.notes
    if case:
        check(case.owner==user.id and case.branch==user.branch and case.step in gates and user.department==steps[case.step][1])
        kind=gates[case.step]
        history=history_for(db,case)
        offer=next(o for o in previous(history,4)["Offers"] if o["selected"])
        if case.step==8:
            amount=offer["value"]
        import json
        notes=json.dumps({"Case":f"LC-{case.id}","Offer":offer,"BOM":previous(history,2),
                         "Request":previous(history,case.step-1)},ensure_ascii=False,indent=2)
    else:
        check(row.owner==user.id)
    check(access.allowed(db,user,kind,"Submit"))
    check(row.version==data.version,"Refresh the record before submitting.",409)
    guard_edit(db,row)
    already_reviewed = db.scalar(select(Review.id).where(
        Review.record == rid, Review.revision == row.version
    ).limit(1))
    check(not already_reviewed, "Save a new revision before resubmitting.", 409)
    p = matching_policy(db, kind, amount, user)
    check(p, "No unique matching policy. Ask the MD to configure routing.", 409)
    ids=reviewers(p.levels)
    contributors=set(db.scalars(select(Contributor.actor).where(Contributor.record==rid)))
    check(all(review_allowed(db,db.get(Employee,i),kind,user) for i in ids),"A reviewer lacks approval access for this scope.",409)
    check(user.id not in ids and not contributors.intersection(ids) and all(valid_reviewer(db,i) for i in ids),
          "Reviewers must be independent, eligible and active.",409)
    snap={k:getattr(row,k) for k in ("title","kind","amount","notes","due","stage")}
    snap.update(kind=kind,amount=amount,notes=notes,branch=user.branch,department=user.department,team=user.team,levels=p.levels,
                names={str(i):db.get(Employee,i).name for i in ids},requester=user.name)
    review=Review(record=rid,revision=row.version,policy=p.id,requester=user.id,snapshot=snap,submitted=now())
    db.add(review)
    log(db,user,f"Submitted record #{rid} v{row.version} under policy #{p.id}")
    commit(db)
    return {"id":review.id}

def matching_policy(db, kind, amount, requester):
    choices = list(db.scalars(
        select(Policy).where(
            Policy.enabled.is_(True), Policy.kind == kind,
            Policy.minimum <= amount, Policy.maximum >= amount,
            Policy.branch.in_(["", requester.branch]),
            Policy.department.in_(["", requester.department]),
        ).order_by(Policy.priority.desc()).limit(2)
    ))
    if not choices or (len(choices) == 2 and choices[0].priority == choices[1].priority):
        return None
    return choices[0]


class Simulation(BaseModel):
    requester: int
    kind: str
    amount: int = Field(ge=0, le=2000000000)


@app.post("/api/v1/reviews/simulate")
def simulate(data: Simulation, user=Depends(current), db=Depends(database)):
    check(user.role == "MD" and db.info.get("tenant"))
    from .commercial import gates

    check(data.kind in stages or data.kind in gates.values(), "Invalid record type.", 422)
    requester = db.get(Employee, data.requester)
    check(requester and active(db, requester.id), "Choose an active employee.", 422)
    if not access.allowed(db, requester, data.kind, "Submit"):
        return {"status": "Requester has no submission permission.", "levels": []}
    policy = matching_policy(db, data.kind, data.amount, requester)
    if not policy:
        return {"status": "No unique matching approval policy.", "levels": []}
    levels = []
    ready = True
    for level in policy.levels:
        entries = []
        for uid in level:
            reviewer = db.get(Employee, uid)
            eligible = bool(reviewer and uid != requester.id and review_allowed(db, reviewer, data.kind, requester))
            ready = ready and eligible
            entries.append({"id": uid, "name": reviewer.name if reviewer else "Unavailable", "eligible": eligible})
        levels.append(entries)
    return {
        "status": "Route matched." if ready else "One or more reviewers are ineligible.",
        "policy": policy.id, "priority": policy.priority, "levels": levels,
    }


class Verdict(BaseModel):
    version:int
    outcome:str
    reason:str=Field(max_length=1000)

def review_allowed(db,reviewer,kind,requester):
    if {"View", "Approve"}.intersection(db.info.get("license", {}).get("restrictions", [])):
        return False
    if "enabled" in db.info and ("Commercial cases" if kind.startswith("Commercial ") else kind) not in db.info["enabled"]:return False
    if not db.get(access.Binding,reviewer.id):return valid_reviewer(db,reviewer.id)
    return valid_reviewer(db,reviewer.id) and access.allowed(db,reviewer,kind,"Approve",requester)

def eligible(db,r,user,events):
    return (r.status=="Pending" and user.id!=r.requester and user.id in r.snapshot["levels"][r.step]
            and all(e.actor!=user.id for e in events) and review_allowed(db,user,r.snapshot["kind"],db.get(Employee,r.requester)))

def intact(db,r):
    owner=db.get(Employee,r.requester)
    row=db.get(Record,r.record)
    from .commercial import linked
    case=linked(db,row.id)
    return (active(db,owner.id) and (case.owner if case else row.owner)==owner.id and row.version==r.revision and
            all(getattr(owner,k)==r.snapshot[k] for k in ("branch","department","team")))

@app.post("/api/v1/reviews/{rid}/decision")
def decide(rid:int,data:Verdict,user=Depends(current),db=Depends(database)):
    r=db.scalar(select(Review).where(Review.id==rid).with_for_update())
    check(r and r.status=="Pending" and data.version==r.version,"Review changed. Refresh.",409)
    events=list(db.scalars(select(Decision).where(Decision.review==rid)))
    check(data.reason.strip(),"Give a reason for the decision.",422)
    outcome=data.outcome
    status=outcome
    step=r.step
    if outcome=="Withdrawn":
        check(user.id==r.requester or user.role=="MD")
    else:
        check(eligible(db,r,user,events))
        check(outcome in ("Approved","Returned","Rejected"),"Invalid decision.",422)
        check(intact(db,r),"Scope changed. Withdraw and revise.",409)
        if outcome=="Approved":
            done={e.actor for e in events}|{user.id}
            if set(r.snapshot["levels"][step])<=done:
                step+=1
            if step<len(r.snapshot["levels"]):
                status="Pending"
    db.add(Decision(review=rid,actor=user.id,reason=data.reason.strip(),outcome=outcome,role=user.role,at=now(),step=r.step))
    changed=db.execute(update(Review).where(Review.id==rid,Review.version==data.version)
                 .values(status=status,step=step,version=data.version+1))
    check(changed.rowcount==1,"Review changed. Refresh.",409)
    log(db,user,f"{outcome} review #{rid} for record #{r.record} v{r.revision}")
    commit(db)
    return {"status":status}

@app.get("/api/v1/reviews")
def inbox(user=Depends(current),db=Depends(database)):
    rows=[]
    for r in db.scalars(select(Review).order_by(Review.id.desc())):
        if "enabled" in db.info and ("Commercial cases" if r.snapshot["kind"].startswith("Commercial ") else r.snapshot["kind"]) not in db.info["enabled"]:continue
        owner=user.id==r.requester
        if owner and not access.allowed(db,user,r.snapshot["kind"],"Submit"):continue
        if not owner and user.role!="MD" and not (user.id in reviewers(r.snapshot["levels"]) and review_allowed(db,user,r.snapshot["kind"],db.get(Employee,r.requester))):
            continue
        events=list(db.scalars(select(Decision).where(Decision.review==r.id).order_by(Decision.id)))
        rows.append(dict(**r.snapshot,id=r.id,record=r.record,revision=r.revision,policy=r.policy,
            version=r.version,status=r.status,submitted=r.submitted,step=r.step,current=intact(db,r),own=owner,
            withdraw=(owner or user.role=="MD") and r.status=="Pending",can=eligible(db,r,user,events),
            events=[dict(name=db.get(Employee,e.actor).name,role=e.role,step=e.step,reason=e.reason,
                         outcome=e.outcome,at=e.at) for e in events]))
    policies=[]
    if user.role=="MD":
        policies=[{c.name:getattr(p,c.name) for c in Policy.__table__.columns}
                  for p in db.scalars(select(Policy).order_by(Policy.id.desc()))]
    return dict(rows=rows,policies=policies)


from . import access
