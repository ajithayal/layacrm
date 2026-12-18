"""Enroll employee-linked roles or queue the three authorized first-login resets."""

import sys
import json
from pathlib import Path

from sqlalchemy import text

from backend.main import Session, engine, hasher
from backend.tenancy import ADMIN, sql


def finalize(action, workspace):
    sandbox = workspace == "layatech-demo" and engine.url.database.startswith("qa_ui_")
    live = workspace == "layatech" and engine.url.database == "laya"
    if engine.url.host != "127.0.0.1" or not (sandbox or live):
        raise RuntimeError("A recognized local Laya database is required.")
    if action not in {"attendance", "passwords"}:
        raise ValueError("Choose attendance or passwords.")
    password = input() if action == "passwords" else None
    if password is not None and not 12 <= len(password) <= 256:
        raise ValueError("Use a temporary password of 12–256 characters.")
    with Session(engine) as db:
        tenant = sql(db, "select id from laya_control.tenants where code=:c and status='Active'",
                     c=workspace).scalar_one()
        sql(db, "select pg_advisory_xact_lock(hashtext(:tenant))", tenant=str(tenant))
        if action == "attendance":
            rows = sql(db, """insert into laya_shared.mobile_grants(tenant_id,employee,state,features,shift)
                select e.tenant_id,e.id,'Active','["Attendance"]','General shift'
                from laya_shared.employees e left join laya_shared.memberships m
                on m.tenant_id=e.tenant_id and m.employee=e.id
                where e.tenant_id=:t and coalesce(m.active,true)
                and e.role not in ('Customer','Vendor','Asset Manager')
                on conflict(tenant_id,employee) do nothing""", t=tenant).rowcount
            activated = sql(db, """update laya_shared.mobile_grants g
                set state='Active', features=case when features ? 'Attendance' then features
                    else features || '["Attendance"]'::jsonb end, updated=now()
                from laya_shared.employees e
                left join laya_shared.memberships m on m.tenant_id=e.tenant_id and m.employee=e.id
                where g.tenant_id=:t and g.tenant_id=e.tenant_id and g.employee=e.id
                and g.state='Invitation pending' and coalesce(m.active,true)
                and e.role not in ('Customer','Vendor','Asset Manager')
                returning g.employee""", t=tenant).scalars().all()
            for employee in activated:
                sql(db, """update laya_control.codes set revoked=now()
                    where tenant=:t and employee=:employee and purpose='Employee'
                    and used is null and revoked is null""", t=tenant, employee=employee)
            print(f"Added attendance access for {rows} employees.")
            print(f"Activated attendance for {len(activated)} pending employee invitations.")
        else:
            users = sql(db, """select id,role,email from laya_shared.employees
                where tenant_id=:t and role in (:admin,'MD') order by role for update""",
                t=tenant, admin=ADMIN).all()
            # The fixture contains further MDs for unrelated tests; only its named owner is used here.
            if sandbox:
                users = [u for u in users if u.role == ADMIN or u.email.startswith("organization-owner@")]
            if len(users) != 2 or {u.role for u in users} != {ADMIN, "MD"}:
                raise RuntimeError("Could not identify exactly one CRM Admin and one Managing Director.")
            identities = json.loads((Path(__file__).resolve().parents[1] / ".local" / "crm-identities.json").read_text(encoding="utf8")) if live else {}
            if live and {u.email for u in users} != set(identities["owners"]):
                raise RuntimeError("Unexpected account identifiers for the live password reset.")
            platform = sql(db,"select email from laya_control.platform where id=1 for update").scalar_one()
            if live and platform != identities["platform"]:
                raise RuntimeError("Unexpected platform administrator identifier.")
            for user in users:
                sql(db,"update laya_shared.employees set password=:p where tenant_id=:t and id=:u",
                    p=hasher.hash(password),t=tenant,u=user.id)
                sql(db,"""delete from laya_control.routes r using laya_shared.sessions s
                    where r.token=s.digest and s.tenant_id=:t and s.employee=:u""",t=tenant,u=user.id)
                sql(db,"delete from laya_shared.sessions where tenant_id=:t and employee=:u",t=tenant,u=user.id)
            sql(db,"update laya_control.platform set password=:p where id=1",p=hasher.hash(password))
            sql(db,"delete from laya_control.sessions")
            for identity in ["platform/1", *(f"{tenant}/{u.id}" for u in users)]:
                db.execute(text("""insert into laya_control.password_change_required(identity)
                    values(:i) on conflict(identity) do update set created=now()"""), {"i": identity})
            print("Queued three required password changes.")
        sql(db,"""insert into laya_control.activity(tenant,actor,action,resource,request_id,result)
            values(:t,'local maintenance',:action,:workspace,gen_random_uuid(),'Success')""",
            t=tenant, action=f"Final configuration: {action}", workspace=workspace)
        db.commit()


if __name__ == "__main__":
    finalize(*sys.argv[1:])
