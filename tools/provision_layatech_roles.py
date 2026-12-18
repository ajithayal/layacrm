"""Provision the authorized role accounts in the local Laya Tech workspace."""

import json
import re
from pathlib import Path
from urllib.parse import quote

from sqlalchemy import make_url

from backend import access, enterprise, saas, tenancy
from backend.main import Employee, Registration, Session, engine, log, register
from tools.demo import JOBS
from tools.laya_demo import ACCOUNTS, EXTRA


def provision():
    endpoint = make_url(str(engine.url))
    if endpoint.host != "127.0.0.1" or endpoint.database != "laya":
        raise RuntimeError("This operation is limited to the live local workspace.")
    password = input()
    if len(password) < 12:
        raise ValueError("The account password must be at least 12 characters.")

    aliases = re.findall(
        r"'([a-z]+)'",
        Path("tools/laya-portals.mjs").read_text(encoding="utf8")
        .split("const aliases = [", 1)[1].split("]", 1)[0],
    )
    existing = {"admin", "md", "assetmanager"}
    specs = {}
    for alias in aliases:
        if alias in existing:
            continue
        if alias in EXTRA:
            specs[alias] = EXTRA[alias]
        else:
            title = ACCOUNTS[alias]
            department, role, modules = JOBS[title]
            specs[alias] = (
                title,
                department,
                role,
                list(access.CATALOG) if modules == "*" else
                list(dict.fromkeys(["Tasks", "Leave requests", *filter(None, modules.split("|"))])),
            )

    with Session(engine) as db:
        sql = tenancy.sql
        tenant = sql(db, """select id from laya_control.tenants
            where code='layatech' and slug='layatech' and name='Laya Tech Pvt. Ltd.'
            and status='Active'""").scalar_one()
        saas.lock(db, tenant)
        db.info["actor"] = "local maintenance"
        current = saas.licensed(db, tenant)
        if current["plan"] != "FREE_TRIAL" or current["seats"] != 10:
            raise RuntimeError("The original trial license has changed.")
        original_plan = sql(db, "select config from laya_control.plans where code=:code",
                            code=current["plan"]).scalar_one()
        plan = dict(original_plan, code="LAYATECH_TRIAL", name="Laya Tech Trial", seats=29)
        sql(db, """insert into laya_control.plans(code,config)
            values(:code,cast(:config as jsonb))""", code=plan["code"], config=json.dumps(plan))
        terms = saas.terms(db, saas.Terms(
            **{k: current[k] for k in ("kind", "starts", "ends", "branches",
                                      "storage", "modules", "renew", "remarks")},
            plan=plan["code"], seats=29,
        ))
        if json.loads(terms["restrictions"]) != current["restrictions"]:
            raise RuntimeError("License restrictions would change.")
        sql(db, """update laya_control.licenses set plan=:plan, seats=:seats,
            version=version+1,updated=now() where tenant=:tenant""",
            plan=plan["code"], seats=29, tenant=tenant)
        saas.event(db, "License seats updated", tenant, current["id"],
                   "Authorized 29 local seats with existing dates and entitlements")

        db.info["license"] = saas.licensed(db, tenant)
        tenancy.enter(db, tenant)
        md = db.query(Employee).filter_by(role="MD").one()
        if sql(db, "select count(*) from employees").scalar_one() != 3 or len(specs) != 26:
            raise RuntimeError("Workspace membership or role inventory has changed.")
        branch = "Head Office"
        created = []
        for alias, (title, department, role, modules) in specs.items():
            if department not in access.department_names(db):
                db.add(access.Department(name=department))
            sql(db, """insert into org_units(branch,department,team)
                values(:branch,:department,'General') on conflict do nothing""",
                branch=branch, department=department)
            db.flush()
            saas.quota(db, branch, employee=True)
            user = register(db, Registration(
                email=alias + "@example.invalid", password=password, name=title,
                branch=branch, department=department, role=role, team="General",
            ))
            sql(db, "update employees set login_alias=:alias where id=:id", alias=alias, id=user.id)
            db.add(enterprise.Membership(employee=user.id, active=True,
                                         manager=None if role in {"Customer", "Vendor"} else md.id))
            if role not in {"Customer", "Vendor"}:
                permitted = (["View", "Value"] if alias == "auditor" else
                             ["View", "Create", "Edit", "Submit", "Value", "Notes"])
                if role == "Manager":
                    permitted += ["Assign", "Approve", "Export"]
                policy = access.Definition(
                    name=title, code="LAYA_" + alias.upper(), scope=access.maximum(user),
                    matrix={kind: [action for action in permitted if action in access.CATALOG[kind]]
                            for kind in modules if kind in tenancy.OPTIONS},
                )
                profile = access.Profile(code=policy.code, author=md.id, version=1,
                                         config=policy.model_dump(mode="json"))
                db.add(profile)
                db.flush()
                db.add(access.Binding(employee=user.id, version=1, grants=[{"id": profile.id}]))
            if alias == "employee":
                sql(db, """insert into mobile_grants(employee,state,features,shift)
                    values(:id,'Active','["Attendance","Expense","Leave","Daily report"]',
                    'General shift')""", id=user.id)
            log(db, md, f"Provisioned role account {alias} ({title})")
            created.append({"alias": alias, "title": title, "role": role})
        db.commit()
    Path(".local/layatech-created-roles.json").write_text(
        json.dumps(created, indent=2), encoding="utf8",
    )
    print(f"Created {len(created)} accounts.")


if __name__ == "__main__":
    provision()
