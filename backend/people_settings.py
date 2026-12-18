"""Tenant holiday calendar and employee designations independent of access roles."""

from datetime import date
import json
from uuid import UUID

from fastapi import Depends
from pydantic import Field
from sqlalchemy import select

from . import enterprise, tenancy
from .main import Employee, app, current, database, log


class Holiday(tenancy.Strict):
    day: date
    name: str = Field(min_length=1, max_length=100)
    branch: str = Field("", max_length=100)


class Designation(tenancy.Strict):
    id: UUID
    name: str = Field(min_length=1, max_length=100)


class CalendarUpdate(tenancy.Strict):
    revision: int
    holidays: list[Holiday] = Field(max_length=500)


class DesignationUpdate(tenancy.Strict):
    revision: int
    designations: list[Designation] = Field(max_length=100)
    assignments: dict[int, UUID] = Field(max_length=2000)


def manager(user, db):
    return bool(db.info.get("tenant") and user.role in ("MD", tenancy.ADMIN))


def require_manager(user, db):
    enterprise.check(manager(user, db))


def snapshot(db, revision=None):
    if revision is not None:
        tenancy.sql(db, "select id from company_info order by id limit 1 for update")
        tenancy.sql(db, "select pg_advisory_xact_lock(hashtext(current_setting('laya.tenant')))")
    result = tenancy.sql(
        db, "select settings,revision,admin_id from company_info order by revision desc limit 1"
    ).one()
    if revision is not None:
        enterprise.check(result.revision == revision, "Settings changed. Reload this page first.", 409)
    return result


def save(db, user, row, action, **fields):
    settings = dict(row.settings, **fields)
    enterprise.check(len(json.dumps(settings)) < 900000, "Settings too large.", 422)
    tenancy.sql(
        db, "insert into company_info(admin_id,settings,revision) values (:u,cast(:s as jsonb),:r)",
        u=row.admin_id, s=json.dumps(settings), r=row.revision + 1,
    )
    log(db, user, action)
    db.commit()
    return {"ok": True}


def branches(settings):
    return [row["name"] for row in settings["branches"]]


@app.get("/api/v1/people/holidays")
def holidays(user=Depends(current), db=Depends(database)):
    enterprise.check(db.info.get("tenant") and user.role not in ("Vendor", "Customer", "Asset Manager"))
    row = snapshot(db)
    entries = row.settings.get("holidays", [])
    can_manage = manager(user, db)
    return {
        "revision": row.revision,
        "manage": can_manage,
        "branches": branches(row.settings) if can_manage else [],
        "holidays": entries if can_manage else [
            item for item in entries if not item["branch"] or item["branch"] == user.branch
        ],
    }


@app.put("/api/v1/people/holidays")
def update_holidays(data: CalendarUpdate, user=Depends(current), db=Depends(database)):
    require_manager(user, db)
    row = snapshot(db, data.revision)
    known = set(branches(row.settings)) | {""}
    seen = set()
    for item in data.holidays:
        enterprise.check(item.branch in known, "Choose an existing branch.", 422)
        key = (item.day, item.branch, item.name.casefold())
        enterprise.check(key not in seen, "Duplicate holiday for that date and branch.", 422)
        seen.add(key)
    return save(
        db, user, row, "Updated holiday calendar",
        holidays=[item.model_dump(mode="json") for item in data.holidays],
    )


def employees(db):
    return db.scalars(
        select(Employee).where(Employee.role.not_in(("Customer", "Vendor"))).order_by(Employee.name)
    )


@app.get("/api/v1/people/designations")
def designations(user=Depends(current), db=Depends(database)):
    require_manager(user, db)
    row = snapshot(db)
    return {
        "revision": row.revision,
        "designations": row.settings.get("designations", []),
        "assignments": row.settings.get("designation_assignments", {}),
        "people": [{"id": person.id, "name": person.name, "department": person.department} for person in employees(db)],
    }


@app.put("/api/v1/people/designations")
def update_designations(data: DesignationUpdate, user=Depends(current), db=Depends(database)):
    require_manager(user, db)
    row = snapshot(db, data.revision)
    ids = {item.id for item in data.designations}
    names = {item.name.casefold() for item in data.designations}
    enterprise.check(len(ids) == len(data.designations) == len(names), "Designation names must be unique.", 422)
    employee_ids = {person.id for person in employees(db)}
    enterprise.check(
        all(employee in employee_ids and designation in ids for employee, designation in data.assignments.items()),
        "Assignments must refer to an employee and an existing designation.", 422,
    )
    return save(
        db, user, row, "Updated job designations",
        designations=[item.model_dump(mode="json") for item in data.designations],
        designation_assignments={str(employee): str(designation) for employee, designation in data.assignments.items()},
    )


def designation_name(settings, employee_id):
    designation = settings.get("designation_assignments", {}).get(str(employee_id))
    return next((item["name"] for item in settings.get("designations", []) if item["id"] == designation), None)
