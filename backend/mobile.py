"""Tenant-scoped app grants and attendance. No background location collection."""

import json, math, uuid
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo
from typing import Literal
from fastapi import Depends, Request
from pydantic import Field, SecretStr
from .main import app, engine, current, database, log, Employee, Login
from . import enterprise
from .tenancy import sql, check, Strict, ENABLED, ADMIN
from . import saas


def migrate():
    with engine.begin() as c:
        run = c.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        if run("select 1 from laya_control.migrations where version=3").scalar():
            migrate_shift_policies(run)
            migrate_employee_portal(run)
            return
        for name, fields in {
            "mobile_grants": "state text not null,features jsonb not null,shift text not null,geo jsonb,updated timestamptz default now(),primary key(tenant_id,employee)",
            "punches": "id uuid primary key,kind text not null,at timestamptz default clock_timestamp(),shift text,status text not null,distance int,accuracy int,note text,reviewer int,foreign key(tenant_id,reviewer) references laya_shared.employees(tenant_id,id)",
            "mobile_reports": "id uuid primary key,kind text not null,at timestamptz default now(),summary text not null,amount integer,status text default 'Pending',reviewer int,foreign key(tenant_id,reviewer) references laya_shared.employees(tenant_id,id)",
        }.items():
            table = "laya_shared." + name
            run(
                f"""create table {table}(tenant_id uuid not null default nullif(current_setting('laya.tenant',true),'')::uuid references laya_control.tenants,
         employee int not null, {fields},foreign key(tenant_id,employee) references laya_shared.employees(tenant_id,id))"""
            )
            run(f"create index on {table}(tenant_id,employee)")
            run(f"alter table {table} enable row level security")
            run(f"alter table {table} force row level security")
            expr = "tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid"
            run(
                f"create policy tenant_boundary on {table} using ({expr}) with check ({expr})"
            )
            run(f"grant select,insert,update,delete on {table} to laya_workspace_v1")
        run("insert into laya_control.migrations(version) values(3)")
        migrate_shift_policies(run)
        migrate_employee_portal(run)


def migrate_employee_portal(run):
    if run("select 1 from laya_control.migrations where version=9").scalar():
        return
    run(
        "alter table laya_shared.mobile_grants add column permission_minutes integer check (permission_minutes between 1 and 540)"
    )
    run(
        "alter table laya_shared.mobile_reports add column details jsonb not null default '{}'::jsonb"
    )
    run("insert into laya_control.migrations(version) values(9)")


DEFAULT_SHIFT_MINUTES = 540


def migrate_shift_policies(run):
    if run("select 1 from laya_control.migrations where version=8").scalar():
        return
    run(
        "alter table laya_shared.mobile_grants add column required_minutes integer check (required_minutes between 1 and 1440)"
    )
    run("alter table laya_shared.punches add column required_minutes integer")
    run("alter table laya_shared.punches add column work_mode text")
    run("alter table laya_shared.mobile_reports add column work_date date")
    run("insert into laya_control.migrations(version) values(8)")


WORK_MODES = (
    "Remote Work",
    "Work From Home",
    "Customer Site",
    "Field Service",
    "Business Travel",
    "Out of Office",
)
ATTENDANCE_REQUESTS = (
    *WORK_MODES,
    "Attendance correction",
    "Missing punch",
    "Late arrival",
    "Early departure",
    "Overtime",
    "Shift change",
)


def personal_access(db, user):
    return allowed(db) and user.role not in ("Customer", "Vendor", "Asset Manager")


if ENABLED:
    migrate()


def allowed(db):
    return "Employee app" in db.info.get("enabled", set())


def access(db, user):
    if not allowed(db):
        return None
    if user.role == ADMIN:
        return "manage"
    return (
        "employee"
        if sql(
            db,
            "select 1 from mobile_grants where employee=:u and state='Active'",
            u=user.id,
        ).scalar()
        else None
    )


def manager(user=Depends(current), db=Depends(database)):
    check(access(db, user) == "manage", "Employee app management unavailable.")
    return user


def policy_manager(db, user):
    return allowed(db) and (
        user.role in (ADMIN, "MD")
        or (user.role == "Manager" and user.department.casefold() in ("hr", "human resources"))
    )


def default_shift_minutes(settings):
    return settings.get("attendance_target_minutes", DEFAULT_SHIFT_MINUTES)


class AttendancePolicy(Strict):
    revision: int = Field(ge=1)
    minutes: int = Field(ge=1, le=1440)


@app.get("/api/v1/mobile/policy")
def attendance_policy(user=Depends(current), db=Depends(database)):
    from . import people_settings

    check(policy_manager(db, user))
    row = people_settings.snapshot(db)
    return {"revision": row.revision, "minutes": default_shift_minutes(row.settings)}


@app.put("/api/v1/mobile/policy")
def update_attendance_policy(data: AttendancePolicy, user=Depends(current), db=Depends(database)):
    from . import people_settings

    check(policy_manager(db, user))
    row = people_settings.snapshot(db, data.revision)
    return people_settings.save(
        db, user, row, "Updated default working-hours target",
        attendance_target_minutes=data.minutes,
    )


def grant(db, user):
    check(personal_access(db, user), "Employee app is unavailable.")
    row = sql(
        db,
        "select * from mobile_grants where employee=:u and state='Active' for update",
        u=user.id,
    ).first()
    check(row, "Employee app access is inactive.")
    return row


class Geo(Strict):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    radius: int = Field(ge=10, le=10000)
    max_accuracy: int | None = Field(None, ge=5, le=1000)


class Release(Strict):
    employees: list[int] = Field(min_length=1, max_length=500)
    action: Literal["Configure", "Release", "Suspend", "Revoke", "Logout"]
    required_minutes: int | None = Field(None, ge=1, le=1440)
    shift: str = Field(min_length=1, max_length=80)
    features: list[Literal["Attendance", "Daily report", "Expense", "Leave"]]
    geo: Geo | None = None
    geofences: list[Geo] = Field(default_factory=list, max_length=8)
    permission_minutes: int | None = Field(None, ge=1, le=540)


@app.get("/api/v1/mobile/manage")
def management(user=Depends(manager), db=Depends(database)):
    return dict(
        people=[
            dict(x)
            for x in sql(
                db,
                """select e.id,e.name,e.email,e.branch,e.department,e.role,coalesce(g.state,'Not released') state,g.shift,g.features
    from employees e left join mobile_grants g on g.employee=e.id left join memberships m on m.employee=e.id
    where coalesce(m.active,true) and (e.role<>:a or e.id=:u) and e.role not in ('Customer','Vendor','Asset Manager') order by e.name""",
                u=user.id,
                a=ADMIN,
            ).mappings()
        ],
        punches=[
            dict(x)
            for x in sql(
                db,
                "select p.*,e.name from punches p join employees e on p.employee=e.id order by p.at desc limit 300",
            ).mappings()
        ],
        reports=[
            dict(x)
            for x in sql(
                db,
                """select r.id,r.employee,r.kind,r.at,r.summary,r.amount,r.status,r.reviewer,r.work_date,
                case when r.employee=:uid then r.details - 'private' else r.details end as details,e.name
                from mobile_reports r join employees e on r.employee=e.id order by r.at desc limit 300""",uid=user.id,
            ).mappings()
        ],
    )


@app.post("/api/v1/mobile/manage")
def release(data: Release, user=Depends(manager), db=Depends(database)):
    tid = db.info["tenant"]
    saas.lock(db, tid)
    employees = []
    for uid in sorted(set(data.employees)):
        target = db.get(Employee, uid)
        check(
            target
            and (
                target.role != ADMIN or (data.action == "Configure" and uid == user.id)
            )
            and personal_access(db, target)
            and enterprise.active(db, uid),
            "Select active employees in this organization.",
            422,
        )
        if data.action in ("Release", "Configure"):
            check(data.features, "Select at least one feature.", 422)
            sql(
                db,
                """insert into mobile_grants(employee,state,features,shift,geo,required_minutes,permission_minutes) values(:u,:state,cast(:f as jsonb),:s,cast(:g as jsonb),:minutes,:permission)
              on conflict(tenant_id,employee) do update set state=excluded.state,features=excluded.features,shift=excluded.shift,geo=excluded.geo,required_minutes=excluded.required_minutes,permission_minutes=excluded.permission_minutes,updated=now()""",
                u=uid,
                f=json.dumps(data.features),
                s=data.shift,
                state="Active" if data.action == "Configure" else "Invitation pending",
                minutes=data.required_minutes,
                g=(
                    json.dumps(
                        [
                            f.model_dump()
                            for f in ([data.geo] if data.geo else []) + data.geofences
                        ]
                    )
                    if (data.geo or data.geofences)
                    else None
                ),
                permission=data.permission_minutes,
            )
        elif data.action != "Logout":
            sql(
                db,
                "update mobile_grants set state=:s,updated=now() where employee=:u",
                s="Suspended" if data.action == "Suspend" else "Revoked",
                u=uid,
            )
        if data.action not in ("Release", "Configure"):
            db.query(Login).filter(Login.employee == uid).delete()
        employees.append((uid, target.name, target.email))
        log(db, user, data.action + " employee app #" + str(uid))
    db.flush()
    sql(db, "reset role")
    sql(db, "set local search_path to public")
    r = saas.org(db, tid)
    for uid, name, email in employees:
        if data.action == "Release":
            saas.issue(db, dict(r, employee=uid, admin=name, email=email), "Employee")
        elif data.action != "Logout":
            sql(
                db,
                "update laya_control.codes set revoked=now() where tenant=:t and employee=:u and purpose='Employee' and used is null",
                t=tid,
                u=uid,
            )
        saas.event(db, "Employee app " + data.action, tid, uid, actor=str(user.id))
    db.commit()
    return {"count": len(employees)}


@app.get("/api/v1/mobile")
def mobile(user=Depends(current), db=Depends(database)):
    check(personal_access(db, user), "Employee app is unavailable.")
    row = sql(db, "select * from mobile_grants where employee=:u", u=user.id).first()
    check(not row or row.state == "Active", "Employee app access is inactive.")
    server_time = datetime.now(timezone.utc)
    attendance = bool(row and "Attendance" in row.features)
    shift_punches = []
    approved_modes = []
    if attendance:
        shift_punches = [
            dict(event)
            for event in sql(
                db,
                """select kind,at,status,shift,required_minutes,work_mode
                from punches where employee=:u and status<>'Rejected'
                and at >= (select max(at) from punches
                    where employee=:u and kind='Punch in' and status<>'Rejected')
                order by at desc""",
                u=user.id,
            ).mappings()
        ]
        approved_modes = [
            mode for mode in sql(
                db,
                """select distinct kind from mobile_reports where employee=:u
                and work_date=:day and status='Approved'""",
                u=user.id,
                day=server_time.astimezone(ZoneInfo("Asia/Kolkata")).date(),
            ).scalars() if mode in WORK_MODES
        ]
    member = db.get(enterprise.Membership, user.id)
    manager = db.get(Employee, member.manager) if member and member.manager else None
    return dict(
        reportingManager=(
            manager.name if manager and enterprise.active(db, manager.id) else None
        ),
        serverTime=server_time,
        shiftPunches=shift_punches,
        approvedWorkModes=approved_modes,
        permissionMinutes=row.permission_minutes if row else None,
        leaveAllocated=bool(
            any(
                item["employee"] == user.id
                for item in db.info.get("company", {}).get("leave_allocations", [])
            )
        ),
        features=row.features if row else [],
        configured=bool(row),
        requests=(
            [
                *ATTENDANCE_REQUESTS,
                *(["Hourly Permission"] if row.permission_minutes else []),
            ]
            if row and "Attendance" in row.features
            else []
        ),
        payroll=bool(row)
        and "Payroll" in db.info["enabled"]
        and not {"Value", "View"}.intersection(db.info["license"]["restrictions"]),
        shift=row.shift if row else None,
        requiredMinutes=(
            (row.required_minutes or default_shift_minutes(db.info["company"])) if row else None
        ),
        gps=bool(row and row.geo),
        punches=[
            dict(r)
            for r in sql(
                db,
                "select kind,at,status,shift,required_minutes,work_mode from punches where employee=:u order by at desc limit 120",
                u=user.id,
            ).mappings()
        ],
        reports=[
            dict(r)
            for r in sql(
                db,
                "select kind,at,summary,amount,status,work_date,details - 'private' as details from mobile_reports where employee=:u order by at desc limit 50",
                u=user.id,
            ).mappings()
        ],
    )


class Punch(Strict):
    id: uuid.UUID
    kind: Literal["Punch in", "Break", "Resume", "Punch out"]
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    accuracy: float | None = Field(None, ge=0, le=1000000)
    note: str = Field("", max_length=300)
    work_mode: (
        Literal[
            "Remote Work",
            "Work From Home",
            "Customer Site",
            "Field Service",
            "Business Travel",
            "Out of Office",
        ]
        | None
    ) = None


def geo_distance(latitude, longitude, fence):
    lat, lon, origin, base = map(
        math.radians, [latitude, longitude, fence["lat"], fence["lon"]]
    )
    h = (
        math.sin((lat - origin) / 2) ** 2
        + math.cos(lat) * math.cos(origin) * math.sin((lon - base) / 2) ** 2
    )
    return round(12742000 * math.asin(min(1, math.sqrt(h))))


@app.post("/api/v1/mobile/punch")
def punch(data: Punch, user=Depends(current), db=Depends(database)):
    # The employee's grant is locked until commit, including the sequence checks.
    g = grant(db, user)
    check("Attendance" in g.features)
    previous = sql(
        db, "select kind,status from punches where id=:i and employee=:u",
        i=data.id, u=user.id,
    ).first()
    if previous:
        check(previous.kind == data.kind, "This attendance entry already exists.", 409)
        return {"status": previous.status}
    last = sql(
        db,
        "select kind,status from punches where employee=:u and status<>'Rejected' order by at desc limit 1",
        u=user.id,
    ).first()
    check(not last or last.status != "Pending", "Awaiting administrator approval.", 409)
    prev = last.kind if last else "Punch out"
    check(
        data.kind
        in {
            "Punch out": ["Punch in"],
            "Punch in": ["Break", "Punch out"],
            "Break": ["Resume"],
            "Resume": ["Break", "Punch out"],
        }[prev],
        "Invalid punch sequence. Refresh your attendance.",
        409,
    )
    # Preserve the shift policy and work mode selected when the shift started.
    opened = (
        sql(
            db,
            """select work_mode,required_minutes from punches
        where employee=:u and kind='Punch in' and status in ('Recorded','Approved')
        order by at desc limit 1""",
            u=user.id,
        ).first()
        if prev != "Punch out"
        else None
    )
    mode = opened.work_mode if opened else (data.work_mode or "Office")
    minutes = (
        (opened.required_minutes or DEFAULT_SHIFT_MINUTES) if opened
        else (g.required_minutes or default_shift_minutes(db.info["company"]))
    )
    if data.work_mode:
        check(data.kind == "Punch in", "Select the work location at check-in.", 422)
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        approved = sql(
            db,
            """select 1 from mobile_reports where employee=:u and work_date=:d
            and kind=:k and status='Approved' limit 1""",
            u=user.id,
            d=today,
            k=mode,
        ).scalar()
        check(approved, "An approved work location request is required for today.", 403)
    distance = accuracy = None
    status = "Recorded"
    if g.geo and mode in (None, "Office") and data.kind.startswith("Punch"):
        status = "Pending"
        if None not in (data.lat, data.lon, data.accuracy):
            fences = g.geo if isinstance(g.geo, list) else [g.geo]
            accuracy = math.ceil(data.accuracy)
            distances = [
                (geo_distance(data.lat, data.lon, fence), fence) for fence in fences
            ]
            distance = min(d for d, _ in distances)
            matched = [
                d
                for d, fence in distances
                if d + accuracy <= fence["radius"]
                and accuracy <= (fence.get("max_accuracy") or fence["radius"])
            ]
            if matched:
                status = "Recorded"
                distance = min(matched)
        else:
            check(data.note, "Provide a reason for manual approval.", 422)
    sql(
        db,
        """insert into punches(employee,id,kind,shift,status,distance,accuracy,note,work_mode,required_minutes)
        values(:u,:i,:k,:s,:r,:d,:a,:n,:m,:minutes)""",
        u=user.id,
        i=data.id,
        k=data.kind,
        s=g.shift,
        r=status,
        d=distance,
        a=accuracy,
        n=data.note,
        m=mode or "Office",
        minutes=minutes,
    )
    log(db, user, "Attendance " + data.kind + " · " + status)
    db.commit()
    return {"status": status}


class Report(Strict):
    kind: Literal[
        "Expense",
        "Daily report",
        "Leave",
        "Remote Work",
        "Work From Home",
        "Customer Site",
        "Field Service",
        "Business Travel",
        "Out of Office",
        "Attendance correction",
        "Missing punch",
        "Late arrival",
        "Early departure",
        "Overtime",
        "Shift change",
        "Hourly Permission",
    ]
    work_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    summary: str = Field(min_length=1, max_length=1000)
    amount: int | None = Field(None, ge=1, le=100000000)


@app.post("/api/v1/mobile/report")
def report(data: Report, user=Depends(current), db=Depends(database)):
    policy = grant(db, user)
    hourly = data.kind == "Hourly Permission"
    attendance = hourly or data.kind in ATTENDANCE_REQUESTS
    check(("Attendance" if attendance else data.kind) in policy.features)
    check(not attendance or data.work_date, "Select the date of the request.", 422)
    check(data.kind != "Expense" or data.amount, "Enter an amount.", 422)
    if data.kind == "Leave":
        from .employee_leave import allocations
        from .tenancy import settings

        check(
            not allocations(settings(db), user.id),
            "Use Leave applications to request an allocated leave type.",
            409,
        )
    details = hourly_request(db, user, policy, data) if hourly else {}
    sql(
        db,
        "insert into mobile_reports(employee,id,kind,summary,amount,work_date,details) values(:u,:i,:k,:s,:a,:d,cast(:details as jsonb))",
        u=user.id,
        i=uuid.uuid4(),
        k=data.kind,
        s=data.summary,
        a=data.amount,
        d=data.work_date,
        details=json.dumps(details),
    )
    log(db, user, "Submitted " + data.kind)
    db.commit()
    return {"ok": True}


def hourly_request(db, user, policy, data):
    check(
        policy.permission_minutes,
        "Hourly permission is not configured for this shift.",
        403,
    )
    check(data.start_time and data.end_time, "Enter a start and an end time.", 422)

    def minutes(value):
        check(
            value.tzinfo is None and not value.second and not value.microsecond,
            "Use local times in minutes.",
            422,
        )
        return value.hour * 60 + value.minute

    start, end = minutes(data.start_time), minutes(data.end_time)
    check(end > start, "End time must be after start time on the same date.", 422)
    existing = (
        sql(
            db,
            """select details from mobile_reports where employee=:u and kind='Hourly Permission'
        and work_date=:day and status in ('Pending','Approved')""",
            u=user.id,
            day=data.work_date,
        )
        .scalars()
        .all()
    )
    check(
        not any(
            start < request["end"] and request["start"] < end for request in existing
        ),
        "This request overlaps another hourly permission.",
        409,
    )
    total = end - start
    check(
        total + sum(request["minutes"] for request in existing)
        <= policy.permission_minutes,
        "This request exceeds the daily permission limit.",
        422,
    )
    return {"start": start, "end": end, "minutes": total}


class Decision(Strict):
    kind: Literal["reports", "punches"]
    id: uuid.UUID
    result: Literal["Approved", "Rejected"]


@app.post("/api/v1/mobile/manage/review")
def review(data: Decision, user=Depends(manager), db=Depends(database)):
    if data.kind=="reports":
        check(not sql(db,"select details->>'approver' from mobile_reports where id=:id for update",id=data.id).scalar(),
              "This request is assigned to an independent manager.",403)
    return record_decision(data,user,db)


def record_decision(data,user,db,reason=""):
    name = "punches" if data.kind == "punches" else "mobile_reports"
    check(
        sql(
            db,
            f"update {name} set status=:s,reviewer=:u where id=:i and status='Pending' and employee<>:u returning id",
            s=data.result,
            u=user.id,
            i=data.id,
        ).first(),
        "Request is no longer pending.",
        409,
    )
    if name=="mobile_reports":
        sql(db,"""update mobile_reports set details=details ||
            jsonb_build_object('decidedAt',now(),'reason',cast(:reason as text))
            where id=:id""",reason=reason,id=data.id)
    log(db, user, data.result + " " + name + " " + str(data.id))
    db.commit()
    return {"ok": True}


@app.get("/api/v1/mobile/calendar")
def personal_calendar(month: str, user=Depends(current), db=Depends(database)):
    employee = grant(db, user)
    check("Attendance" in employee.features)
    try:
        first = date.fromisoformat(month + "-01")
        check(
            len(month) == 7 and 2000 <= first.year < 9999, "Choose a valid month.", 422
        )
    except ValueError:
        check(False, "Choose a valid month.", 422)
    return [
        dict(row)
        for row in sql(
            db,
            """
            with events as (
                select at, kind, status, required_minutes, work_mode,
                    sum((kind='Punch in')::integer) over(order by at,id) as session,
                    lead(at) over(order by at,id) as next_at
                from punches where employee=:employee and status<>'Rejected'
            ), shifts as (
                select min(at) filter(where kind='Punch in') as started,
                    max(at) filter(where kind='Punch out') as finished,
                    bool_or(status='Pending') as pending,
                    max(work_mode) filter(where kind='Punch in') as location,
                    max(required_minutes) filter(where kind='Punch in') as target,
                    coalesce(sum(extract(epoch from next_at-at)) filter(where kind in ('Punch in','Resume')),0) as work,
                    coalesce(sum(extract(epoch from next_at-at)) filter(where kind='Break'),0) as rest
                from events group by session
            )
            select (started at time zone 'Asia/Kolkata')::date as day,
                started, finished,
                case when pending then 'Pending review' when finished is not null then 'Present' else 'Open shift' end as status,
                coalesce(location,'Office') as location,
                case when finished is not null and not pending then floor(work/60)::int end as worked_minutes,
                case when finished is not null and not pending then floor(rest/60)::int end as break_minutes,
                coalesce(target,:default_target)::int as target_minutes,
                case when finished is not null and not pending then greatest(0,floor(work/60)::int-coalesce(target,:default_target)) end as overtime_minutes
            from shifts
            where (started at time zone 'Asia/Kolkata')::date >= cast(:first as date)
              and (started at time zone 'Asia/Kolkata')::date < cast(:first as date)+interval '1 month'
            order by started desc
        """,
            employee=user.id,
            first=first,
            default_target=DEFAULT_SHIFT_MINUTES,
        ).mappings()
    ]


@app.get("/api/v1/mobile/assets")
def personal_assets(user=Depends(current), db=Depends(database)):
    grant(db, user)
    if (
        "IT assets" not in db.info["enabled"]
        or "View" in db.info["license"]["restrictions"]
    ):
        return []
    return [
        dict(row)
        for row in sql(
            db,
            """
            select id,title,asset->>'tag' as tag,asset->>'type' as category,
                asset->>'model' as model, asset->>'serial' as serial,
                asset->>'make' as make,asset->>'condition' as condition,
                asset->>'cpu' as cpu,asset->>'ram' as ram,asset->>'os' as os,
                asset->>'mouse' as mouse,asset->>'bag' as bag,
                asset->>'ssd' as ssd,asset->>'hdd' as hdd,
                asset->>'location' as location,asset->>'floor' as floor,
                (select coalesce(jsonb_agg(jsonb_build_object(
                    'status',m.status,'kind',m.kind,'at',m.at) order by m.at desc),'[]'::jsonb)
                  from mobile_reports m where m.employee=:employee
                  and m.details->>'asset'=records.id::text) as history,
                asset_profile->'facts'->>'assignedDate' as issued,
                asset_profile->'facts'->>'warrantyEnd' as warranty
            from records where kind='IT assets' and stage='Assigned'
                and case when nullif(asset_profile->'facts'->>'employeeId','') is not null
                    then asset_profile->'facts'->>'employeeId'=cast(:employee as text)
                    else owner=:employee and coalesce(asset->>'custodian','') in ('',:name) end
                and asset->>'mode'='Device' and id not in (select record from archived_records)
            order by title,id
        """,
            employee=user.id, name=user.name,
        ).mappings()
    ]


@app.get("/api/v1/mobile/manage/attendance")
def attendance(month: str, user=Depends(manager), db=Depends(database)):
    """Payroll input for completed shifts by punch-in month in India."""
    from .access import attachment
    from datetime import date

    check("Export" not in db.info["license"]["restrictions"])
    records = hours(db, month)
    result = attachment(
        "Attendance " + month,
        [
            "ID",
            "Name",
            "Branch",
            "Department",
            "Shift",
            "Completed shifts",
            "Unresolved shifts",
            "Worked hours",
            "Break hours",
        ],
        records,
        True,
    )
    log(db, user, "Exported attendance " + month)
    db.commit()
    return result


def hours(db, month):
    from datetime import date

    try:
        first = date.fromisoformat(month + "-01")
        check(
            len(month) == 7 and 2000 <= first.year < 9999, "Choose a valid month.", 422
        )
    except ValueError:
        check(False, "Choose a valid month.", 422)
    return sql(
        db,
        """
      with events as (
        select employee,kind,shift,status,at,
          sum((kind='Punch in')::integer) over(partition by employee order by at,id) as session,
          lead(at) over(partition by employee order by at,id) as until_at
        from punches where status<>'Rejected'
      ), sessions as (
        select employee,session,min(at) filter(where kind='Punch in') as started,
          min(shift) as shift, bool_or(status='Pending') as pending,
          max(at) filter(where kind='Punch out') as finished,
          sum(extract(epoch from until_at-at)) filter(where kind in ('Punch in','Resume')) as worked,
          sum(extract(epoch from until_at-at)) filter(where kind='Break') as rest
        from events group by employee,session
      )
      select employee,e.name,e.branch,e.department,shift,
        count(*) filter(where finished is not null and not pending) as completed,
        count(*) filter(where finished is null or pending) as exceptions,
        round(coalesce(sum(worked) filter(where finished is not null and not pending),0)/3600,2) as hours,
        round(coalesce(sum(rest) filter(where finished is not null and not pending),0)/3600,2) as breaks
      from sessions join employees e on employee=e.id
      where (started at time zone 'Asia/Kolkata')::date>=cast(:first as date)
        and (started at time zone 'Asia/Kolkata')::date<cast(:first as date)+interval '1 month'
      group by employee,e.name,e.branch,e.department,shift order by e.name,employee,shift
    """,
        first=first,
    )

class ServiceRequest(Strict):
    kind: Literal[
        "Asset Acknowledgement", "Request New Asset", "Asset Replacement Request",
        "Asset Repair Request", "Asset Return Request", "Create Support Ticket",
        "IT Support", "HR Support", "Accounts Support", "Training & Development",
        "Employee Grievance", "Resignation & Exit Request", "Advance Salary Request",
        "Employee Loan Request", "Permission Request", "IT Access Request", "Software Access Request",
        "Training Requests", "Employee Feedback", "Suggestions & Complaints",
    ]
    summary: str = Field(min_length=1, max_length=1000)
    asset: int | None = None
    priority: Literal["Low", "Medium", "High", "Critical"] = "Medium"
    category: str = Field(default="General", min_length=1, max_length=64)
    subject: str = Field(default="", max_length=160)
    approver: int | None = None


SUPPORT = ("Create Support Ticket", "IT Support", "HR Support", "Accounts Support")


@app.post("/api/v1/mobile/service")
def service_request(data: ServiceRequest, user=Depends(current), db=Depends(database)):
    grant(db, user)
    summary = data.summary.strip()
    check(bool(summary), "Describe your request.", 422)
    if "Asset" in data.kind:
        check("IT assets" in db.info["enabled"] and "View" not in db.info["license"]["restrictions"])
    check("Create" not in db.info["license"]["restrictions"])
    details = {}
    if data.approver is not None:
        check(data.kind=="Request New Asset")
        from .handover import approvers
        check(any(a["id"]==data.approver for a in approvers(db,user)),
              "Choose an eligible asset approver.",422)
        details["approver"]=data.approver
    if data.kind in SUPPORT:
        check(bool(data.category.strip()), "Choose a category.", 422)
        details = dict(priority=data.priority, category=data.category.strip(), subject=data.subject.strip())
    if data.kind.startswith("Asset ") or data.asset is not None:
        check(data.kind.startswith("Asset ") or data.kind in ("Create Support Ticket","IT Support"))
        sql(db, "select id from records where id=:id for update", id=data.asset)
        details["asset"] = data.asset
        check(any(item["id"] == data.asset for item in personal_assets(user, db)),
              "Select an asset currently assigned to you.", 422)
        summary = f"Asset #{data.asset} · {summary}"
    direct=data.kind=="Asset Repair Request" or (data.kind=="IT Support" and data.asset is not None)
    if direct:
        details.update(direct=True,category="Asset repair",priority=data.priority,subject=data.subject.strip() or "Asset repair",version=0)
    ref = uuid.uuid4()
    sql(db, """insert into mobile_reports(employee,id,kind,summary,details)
            values(:employee,:ref,:kind,:summary,cast(:details as jsonb))""",
        employee=user.id, ref=ref, kind="IT Support" if direct else data.kind, summary=summary,details=json.dumps(details))
    if direct:
        sql(db,"update mobile_reports set status='Approved' where id=:id",id=ref)
    if data.asset:
        from .asset_profiles import event
        event(db,user,data.asset,data.kind,str(ref))
    log(db, user, "Submitted employee request " + str(ref))
    db.commit()
    return {"reference": str(ref)}


@app.get("/api/v1/mobile/sessions")
def personal_sessions(request: Request, user=Depends(current), db=Depends(database)):
    from .main import digest
    grant(db, user)
    token = digest(request.cookies.get("laya", ""))
    return [dict(row) for row in sql(db, """select digest=:token as current_session,
            to_timestamp(expires) as expiry from sessions
            where employee=:employee and expires>extract(epoch from now())
            order by expires desc""", token=token, employee=user.id).mappings()]


class OwnPassword(Strict):
    replacement: SecretStr = Field(min_length=12, max_length=256)
    confirm: SecretStr = Field(min_length=12, max_length=256)


@app.post("/api/v1/me/password")
def change_own_password(data: OwnPassword, request: Request, user=Depends(current), db=Depends(database)):
    from .main import digest, hasher
    from .tenancy import limit
    from argon2.exceptions import VerifyMismatchError
    check(db.info.get("tenant"))
    limit(request, "profile-password", 5)
    token = request.cookies.get("laya", "")
    parts = token.split(".")
    now = int(datetime.now(timezone.utc).timestamp())
    check(len(parts) == 3 and parts[0] == "org" and parts[1].isdigit()
          and 0 <= now - int(parts[1]) <= 600,
          "For security, sign out and sign back in before changing your password.", 403)
    value = data.replacement.get_secret_value()
    check(value == data.confirm.get_secret_value() and len(value.strip()) >= 12,
          "Use at least 12 characters and confirm the same password.", 422)
    row = sql(db, "select password from employees where id=:i for update", i=user.id).one()
    session = digest(token)
    check(db.query(Login).filter(Login.employee == user.id, Login.digest == session,
                                 Login.expires > now).with_for_update().first(),
          "Sign in again.", 401)
    try:
        hasher.verify(row.password, value)
    except VerifyMismatchError:
        pass
    else:
        check(False, "Choose a different password.", 422)
    user.password = hasher.hash(value)
    db.query(Login).filter(Login.employee == user.id, Login.digest != session).delete()
    log(db, user, "Changed own password")
    db.commit()
    return {"ok": True}


class PersonalPassword(Strict):
    password: SecretStr = Field(min_length=1, max_length=256)
    replacement: SecretStr = Field(min_length=12, max_length=256)


@app.post("/api/v1/mobile/password")
def personal_password(data: PersonalPassword, request: Request, user=Depends(current), db=Depends(database)):
    from .main import digest, hasher
    from .tenancy import limit, matches
    grant(db, user)
    limit(request, "employee-password", 5)
    row = sql(db, "select password from employees where id=:i for update", i=user.id).one()
    check(matches(row, data), "Current password is incorrect.", 403)
    check(data.password != data.replacement, "Choose a different password.", 422)
    user.password = hasher.hash(data.replacement.get_secret_value())
    db.query(Login).filter(Login.employee == user.id,
                           Login.digest != digest(request.cookies.get("laya", ""))).delete()
    log(db, user, "Changed own password")
    db.commit()
    return {"ok": True}


@app.get("/api/v1/mobile/history")
def personal_history(user=Depends(current), db=Depends(database)):
    grant(db, user)
    return [dict(row) for row in sql(db, """select id,kind,at,summary,status,amount,details - 'private' as details
            from mobile_reports where employee=:employee order by at desc""",
            employee=user.id).mappings()]


class TicketUpdate(Strict):
    id: uuid.UUID
    version: int = Field(ge=0)
    technician: int | None = None
    action: Literal["Assign","Reply", "Private note", "Start", "Wait for user", "Resolve", "Close", "Reopen"]
    message: str = Field(min_length=1, max_length=2000)


def ticket_event(db, user, data, internal, asset_agent=False):
    check(not {"Edit","View"}.intersection(db.info["license"]["restrictions"]))
    message = data.message.strip()
    check(message, "Enter a message.", 422)
    row = sql(db, '''select employee, kind, status, details from mobile_reports
        where id=:id and (:internal or employee=:actor) for update''',
        id=data.id,internal=internal,actor=user.id).first()
    check(row and row.kind in SUPPORT and (not internal or row.employee != user.id))
    detail = dict(row.details)
    check(detail.get("version",0)==data.version, "Ticket changed. Refresh and retry.",409)
    if internal and user.role!=ADMIN and not asset_agent:
        check(detail.get("technician")==user.id and row.kind in SUPPORT[:2]
              and row.status=="Approved" and db.get(Employee,row.employee).branch==user.branch and technician(db,user))
    status = detail.get("state",row.status)
    if data.action=="Assign":
        check(internal and user.role==ADMIN and row.status=="Approved"
              and status not in ("Resolved","Closed") and row.kind in SUPPORT[:2])
        target = db.get(Employee,data.technician) if data.technician else None
        check(target and target.id!=row.employee and technician(db,target)
              and target.branch==db.get(Employee,row.employee).branch,"Choose an eligible technician.",422)
        detail.update(technician=target.id,agent=target.name,state="Assigned")
        message=target.name+" - "+message
    transitions = {
        "Start": (("Approved","Assigned","Reopened","Waiting for user"),"In progress"),
        "Wait for user": (("In progress",),"Waiting for user"),
        "Resolve": (("In progress","Waiting for user"),"Resolved"),
        "Close": (("Resolved",),"Closed"),
        "Reopen": (("Resolved","Closed"),"Reopened"),
    }
    check(internal or data.action in ("Reply","Close","Reopen"))
    private = data.action == "Private note"
    if data.action in transitions:
        allowed, target = transitions[data.action]
        check(row.status=="Approved" and status in allowed, "Invalid ticket transition.",409)
        detail["state"]=target
    else:
        check(status not in ("Closed","Rejected"), "Ticket is closed.",409)
    stamp=datetime.now(timezone.utc).isoformat()
    detail.setdefault("private" if private else "messages",[]).append(
        dict(at=stamp, actor=user.name, action=data.action, message=message))
    if not private:
        detail["version"]=data.version+1
        detail["updated"]=stamp
        if internal and data.action!="Assign":
            detail.setdefault("response",stamp)
    sql(db,"update mobile_reports set details=cast(:body as jsonb) where id=:id",
        body=json.dumps(detail),id=data.id)
    if detail.get("asset") and data.action in transitions:
        from .asset_profiles import event
        event(db,user,detail["asset"],"Support "+detail["state"],str(data.id))
    log(db,user,f"Support {data.action} {data.id}")
    db.commit()
    return {"ok":True}


@app.post("/api/v1/mobile/support")
def reply(data: TicketUpdate,user=Depends(current),db=Depends(database)):
    grant(db,user)
    return ticket_event(db,user,data,False)


@app.post("/api/v1/mobile/manage/support")
def internal_reply(data: TicketUpdate,user=Depends(current),db=Depends(database)):
    check(access(db,user)=="manage" or technician(db,user))
    return ticket_event(db,user,data,True)


def technician(db,user):
    from . import access as rights
    if not (user.department=="Support" and user.role in ("Team Member","Team Leader","Manager")
            and access(db,user)=="employee" and enterprise.active(db,user.id)):
        return False
    grants=rights.effective(db,user)
    return not rights.employee_role(user,grants) and all(
        rights.permits(grants,user,"Tickets",action,user) for action in ("View","Edit","Notes"))


@app.get("/api/v1/mobile/manage/support")
def queue(user=Depends(current),db=Depends(database)):
    admin=access(db,user)=="manage"
    check(admin or technician(db,user))
    check("View" not in db.info["license"]["restrictions"])
    reports=sql(db, """select r.id,r.kind,r.at,r.summary,r.details,r.employee,r.status,e.name,e.branch
        from mobile_reports r join employees e on r.employee=e.id where r.employee<>:uid
        and r.kind in ('Create Support Ticket','IT Support','Accounts Support','HR Support')
        and (:admin or (r.kind in ('Create Support Ticket','IT Support') and r.status='Approved'
             and e.branch=:branch and r.details->>'technician'=:agent))
        order by r.at desc""",uid=user.id,admin=admin,branch=user.branch,agent=str(user.id))
    staff=[]
    if admin:
        for candidate in db.query(Employee).filter(Employee.department=="Support"):
            if technician(db,candidate):
                staff.append(dict(id=candidate.id,name=candidate.name,branch=candidate.branch))
    return dict(reports=[dict(r) for r in reports.mappings()],staff=staff)
