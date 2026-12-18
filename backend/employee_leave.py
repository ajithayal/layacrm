"""Leave allocations and dated requests using the employee approval inbox."""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from uuid import UUID, uuid4
import json

from fastapi import Depends
from pydantic import Field

from . import mobile, people_settings
from .main import app, current, database, log
from .tenancy import Strict, check, sql


class Allocation(Strict):
    id: UUID
    employee: int
    name: str = Field(min_length=1, max_length=80)
    first: date
    last: date
    half_days: int = Field(ge=0, le=732)


class AllocationUpdate(Strict):
    revision: int
    allocations: list[Allocation] = Field(max_length=2000)


class Application(Strict):
    allocation: UUID
    first: date
    last: date
    half_day: date | None = None
    reason: str = Field(min_length=1, max_length=1000)


def allocations(settings, employee=None):
    return [
        item
        for item in settings.get("leave_allocations", [])
        if employee is None or item["employee"] == employee
    ]


def applications(db, employee):
    return list(
        sql(
            db,
            """
        select id, status, at, details
        from mobile_reports
        where employee=:u and kind='Leave application'
        order by at desc,id desc
    """,
            u=employee,
        ).mappings()
    )


def local_today():
    return datetime.now(ZoneInfo("Asia/Kolkata")).date()


def balances(items, requests):
    result = []
    for item in items:
        used = pending = 0
        for request in requests:
            detail = request["details"]
            if detail.get("allocation") == item["id"]:
                if request["status"] == "Approved":
                    used += detail["half_days"]
                if request["status"] == "Pending":
                    pending += detail["half_days"]
        remaining = item["half_days"] - used - pending
        expired = date.fromisoformat(item["last"]) < local_today()
        result.append(
            dict(
                item,
                used=used,
                pending=pending,
                expired=remaining if expired else 0,
                available=0 if expired else remaining,
            )
        )
    return result


@app.get("/api/v1/mobile/manage/leave")
def manage(user=Depends(mobile.manager), db=Depends(database)):
    row = people_settings.snapshot(db)
    return {
        "revision": row.revision,
        "allocations": allocations(row.settings),
        "employees": [
            {"id": employee.id, "name": employee.name, "branch": employee.branch}
            for employee in people_settings.employees(db)
        ],
    }


@app.put("/api/v1/mobile/manage/leave")
def update(data: AllocationUpdate, user=Depends(mobile.manager), db=Depends(database)):
    # Serialize allocation changes with requests in this tenant.
    row = people_settings.snapshot(db, data.revision)
    ids = {str(item.id): item for item in data.allocations}
    check(len(ids) == len(data.allocations), "Duplicate allocation.", 422)
    members = {employee.id for employee in people_settings.employees(db)}
    prior = {}
    for item in data.allocations:
        check(
            item.employee in members
            and item.first <= item.last
            and (item.last - item.first).days <= 366,
            "Choose an employee and an allocation period of up to one year.",
            422,
        )
        key = (item.employee, item.name.casefold())
        for other in prior.setdefault(key, []):
            check(
                item.last < other.first or item.first > other.last,
                "Date ranges overlap for this employee and leave type.",
                422,
            )
        prior[key].append(item)
    active = sql(
        db,
        """
        select employee, details->>'allocation' as id,
          sum((details->>'half_days')::int) as reserved,
          min((details->>'first')::date) as first, max((details->>'last')::date) as last
        from mobile_reports where kind='Leave application' and status in ('Pending','Approved')
        group by employee, details->>'allocation'
    """,
    ).mappings()
    for record in active:
        item = ids.get(record["id"])
        check(
            item
            and item.employee == record["employee"]
            and item.half_days >= record["reserved"]
            and item.first <= record["first"]
            and item.last >= record["last"],
            "An allocation must retain its requested days and reserved balance.",
            409,
        )
    return people_settings.save(
        db,
        user,
        row,
        "Updated employee leave allocations",
        leave_allocations=[item.model_dump(mode="json") for item in data.allocations],
    )


@app.get("/api/v1/mobile/leave")
def personal(user=Depends(current), db=Depends(database)):
    grant = mobile.grant(db, user)
    check("Leave" in grant.features)
    row = people_settings.snapshot(db)
    requests = applications(db, user.id)
    return {
        "allocations": balances(allocations(row.settings, user.id), requests),
        "requests": [dict(item) for item in requests[:100]],
    }


@app.post("/api/v1/mobile/leave")
def request(data: Application, user=Depends(current), db=Depends(database)):
    check(db.info.get("tenant") and mobile.personal_access(db, user))
    sql(db, "select pg_advisory_xact_lock(hashtext(current_setting('laya.tenant')))")
    policy = mobile.grant(db, user)
    check("Leave" in policy.features)
    settings = people_settings.snapshot(db).settings
    current = next(
        (
            item
            for item in allocations(settings, user.id)
            if item["id"] == str(data.allocation)
        ),
        None,
    )
    check(current, "Choose one of your leave allocations.", 404)
    check(
        date.fromisoformat(current["last"]) >= local_today(),
        "This leave allocation has expired.",
        422,
    )
    check(
        date.fromisoformat(current["first"])
        <= data.first
        <= data.last
        <= date.fromisoformat(current["last"]),
        "Dates must fall within the allocated period.",
        422,
    )
    if data.half_day:
        check(
            data.first <= data.half_day <= data.last,
            "Half-day date must be within the request.",
            422,
        )
    holidays = {
        item["day"]
        for item in settings.get("holidays", [])
        if not item["branch"] or item["branch"] == user.branch
    }
    days = [
        data.first + timedelta(days=offset)
        for offset in range((data.last - data.first).days + 1)
        if (data.first + timedelta(days=offset)).weekday() < 5
        and (data.first + timedelta(days=offset)).isoformat() not in holidays
    ]
    check(
        days and (not data.half_day or data.half_day in days),
        "Choose a working day for the request and any half day.",
        422,
    )
    amount = 2 * len(days) - bool(data.half_day)
    history = applications(db, user.id)
    for row in history:
        detail = row["details"]
        if row["status"] in ("Approved", "Pending"):
            check(
                data.last.isoformat() < detail["first"]
                or data.first.isoformat() > detail["last"],
                "This request overlaps another leave application.",
                409,
            )
    available = balances([current], history)[0]["available"]
    check(amount <= available, "Requested leave exceeds the available balance.", 422)
    report = uuid4()
    details = dict(
        allocation=str(data.allocation),
        type=current["name"],
        first=data.first.isoformat(),
        last=data.last.isoformat(),
        half_day=data.half_day.isoformat() if data.half_day else None,
        half_days=amount,
        reason=data.reason,
    )
    sql(
        db,
        """
        insert into mobile_reports(employee,id,kind,summary,work_date,details)
        values(:u,:id,'Leave application',:summary,:day,cast(:details as jsonb))
    """,
        u=user.id,
        id=report,
        day=data.first,
        details=json.dumps(details),
        summary=f"{current['name']} · {amount/2:g} days · {data.first} to {data.last} · {data.reason}",
    )
    log(db, user, "Submitted dated leave application")
    db.commit()
    return {"id": report}
