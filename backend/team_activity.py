"""Team activity is limited to task-authorized users in the same workspace."""
import uuid
from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import Depends
from pydantic import Field
from sqlalchemy import select

from . import access, enterprise
from .main import app, engine, current, database, Employee, Record, log, scope
from .tenancy import ENABLED, Strict, check, sql

if ENABLED:
    with engine.begin() as conn:
        run = conn.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        run("""create table if not exists laya_shared.team_calls(
          tenant_id uuid not null default nullif(current_setting('laya.tenant',true),'')::uuid,
          id uuid primary key, owner int not null, branch text not null,
          department text not null, team text not null, contact text not null,
          direction text not null, outcome text not null, minutes int not null,
          follow_up date, notes text not null, task int, logged timestamptz not null default now(),
          foreign key(tenant_id,owner) references laya_shared.employees(tenant_id,id))""")
        run("alter table laya_shared.team_calls enable row level security")
        run("alter table laya_shared.team_calls force row level security")
        run("drop policy if exists team_boundary on laya_shared.team_calls")
        run("""create policy team_boundary on laya_shared.team_calls using
            (tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid)""")
        run("grant select,insert on laya_shared.team_calls to laya_workspace_v1")
        run("create index if not exists calls_by_member on laya_shared.team_calls(tenant_id,owner,logged desc)")


class Call(Strict):
    contact: str = Field(min_length=1, max_length=120)
    direction: Literal["Inbound", "Outbound"]
    outcome: Literal["Connected", "No answer", "Busy", "Callback requested"]
    minutes: int = Field(ge=0, le=1440)
    follow_up: date | None = None
    notes: str = Field(default="", max_length=1000)
    task: int | None = None


def authorize(db, user):
    check(db.info.get("tenant") and user.role in ("Team Leader", "Team Member"))
    rights = access.effective(db, user)
    check(access.permits(rights, user, "Tasks", "View", user))
    return rights


@app.get("/api/v1/team-activity")
def activity(user=Depends(current), db=Depends(database)):
    rights = authorize(db, user)
    members = []
    for member in db.scalars(scope(user, select(Employee)).order_by(Employee.name)):
        if member.id != user.id and member.role != "Team Member":
            continue
        if not access.permits(rights, user, "Tasks", "View", member) or not enterprise.active(db, member.id):
            continue
        if not access.allowed(db, member, "Tasks", "View", member):
            continue
        members.append(dict(id=member.id, name=member.name,
            assign=all(access.permits(rights,user,"Tasks",a,member) for a in ("Create","Assign")),
            calls=access.permits(rights,user,"Tasks","Notes",member)))
    allowed = [m["id"] for m in members if m["calls"]]
    calls = sql(db, """select owner,contact,direction,outcome,minutes,follow_up,notes,task,logged
        from team_calls where owner=any(cast(:ids as int[])) and
        (owner=:me or (branch=:branch and department=:dept and team=:team))
        order by logged desc""", ids=allowed, me=user.id, branch=user.branch,
        dept=user.department, team=user.team).mappings() if allowed else []
    return dict(members=members, calls=[dict(c) for c in calls],
        canLog=all(access.permits(rights,user,"Tasks",a,user) for a in ("Notes","Create")))


@app.post("/api/v1/team-activity/calls")
def add_call(data: Call, user=Depends(current), db=Depends(database)):
    rights = authorize(db, user)
    check(all(access.permits(rights,user,"Tasks",a,user) for a in ("Notes","Create")))
    if data.task is not None:
        record = db.scalar(select(Record).where(Record.id==data.task, Record.kind=="Tasks",
            Record.owner==user.id).with_for_update())
        check(record and not db.get(access.Archived, data.task), "Select an active task assigned to you.", 403)
    check(data.outcome != "Callback requested" or data.follow_up, "Choose a callback date.", 422)
    check(not data.follow_up or data.follow_up >= datetime.now(ZoneInfo("Asia/Kolkata")).date(),
        "Follow-up cannot be in the past.", 422)
    sql(db, """insert into team_calls(id,owner,branch,department,team,contact,direction,outcome,
        minutes,follow_up,notes,task) values(:id,:owner,:branch,:dept,:team,:contact,:direction,
        :outcome,:minutes,:follow_up,:notes,:task)""", id=uuid.uuid4(), owner=user.id,
        branch=user.branch, dept=user.department, team=user.team, **data.model_dump())
    log(db,user,"Logged team call")
    db.commit()
    return {"ok":True}
