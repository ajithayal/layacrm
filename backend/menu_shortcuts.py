"""Tenant menu preferences. Page authorization remains with each destination."""
import json
from typing import Annotated

from fastapi import Depends
from pydantic import Field

from . import enterprise, tenancy
from .main import app, current, database, log, roles, stages

EXTRA_ROUTES = {
    "Dashboard", "Coordination", "Company settings", "Organization", "Employees",
    "Role management", "Policies", "Audit log", "Approvals", "Archive",
    "Approval simulation", "Organization overview", "Notifications", "Personal settings",
    "Holiday calendar", "Designation management",
    "Employee app", "Employee App Management", "Commercial cases", "Reports",
}
Label = Annotated[str, Field(min_length=1, max_length=80)]


class Shortcut(tenancy.Strict):
    label: Label
    group: Label
    target: Label
    role: str = Field("", max_length=80)
    branch: str = Field("", max_length=80)
    department: str = Field("", max_length=80)


class Update(tenancy.Strict):
    revision: int
    shortcuts: list[Shortcut] = Field(max_length=40)


def visible(settings, user):
    return [
        entry
        for entry in settings.get("menu_shortcuts", [])
        if all(
            not entry.get(field) or entry[field] == getattr(user, field)
            for field in ("role", "branch", "department")
        )
    ]


def manager(user=Depends(current), db=Depends(database)):
    enterprise.check(db.info.get("tenant") and user.role in ("MD", tenancy.ADMIN))
    return user


def snapshot(db):
    return tenancy.sql(
        db, "select settings,revision,admin_id from company_info order by revision desc limit 1"
    ).one()


@app.get("/api/v1/menu/shortcuts")
def get_shortcuts(user=Depends(manager), db=Depends(database)):
    row = snapshot(db)
    return {
        "revision": row.revision,
        "shortcuts": row.settings.get("menu_shortcuts", []),
        "roles": [*roles, tenancy.ADMIN, "Asset Manager"],
        "branches": [branch["name"] for branch in row.settings["branches"]],
        "departments": sorted({unit[1] for unit in enterprise.units(db)}),
        "targets": sorted(set(stages) | EXTRA_ROUTES),
    }


@app.put("/api/v1/menu/shortcuts")
def save_shortcuts(data: Update, user=Depends(manager), db=Depends(database)):
    # Match the locking order for updates to other company settings.
    tenancy.sql(db, "select id from company_info order by id limit 1 for update")
    tenancy.sql(db, "select pg_advisory_xact_lock(hashtext(current_setting('laya.tenant')))")
    old = snapshot(db)
    enterprise.check(old.revision == data.revision, "Settings changed. Reload Menu management.", 409)
    options = get_shortcuts(user, db)
    seen = set()
    for row in data.shortcuts:
        enterprise.check(row.target in options["targets"], "Unknown menu destination.", 422)
        for field in ("role", "branch", "department"):
            value = getattr(row, field)
            enterprise.check(not value or value in options[field + ("es" if field == "branch" else "s")], "Invalid menu audience.", 422)
        key = (row.label.casefold(), row.group.casefold(), row.role, row.branch, row.department)
        enterprise.check(key not in seen, "Duplicate menu label for this group and audience.", 422)
        seen.add(key)
    settings = dict(old.settings, menu_shortcuts=[row.model_dump() for row in data.shortcuts])
    enterprise.check(len(json.dumps(settings)) < 900000, "Settings too large.", 422)
    tenancy.sql(
        db, "insert into company_info(admin_id,settings,revision) values (:u,cast(:v as jsonb),:r)",
        u=old.admin_id, v=json.dumps(settings), r=old.revision + 1,
    )
    log(db, user, "Updated workspace menu shortcuts")
    db.commit()
    return {"ok": True}
