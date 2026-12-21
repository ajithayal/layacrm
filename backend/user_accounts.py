"""Company administrator edits for existing tenant accounts."""
import re
from typing import Literal
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from pydantic import Field, SecretStr
from sqlalchemy.exc import IntegrityError

from . import saas, employee_space, enterprise, delivery
from .main import app, engine, attempts, database, digest, hasher, log
from .tenancy import ENABLED, ADMIN, Address, Strict, check, company_admin, limit, matches, sql



if ENABLED:
    with engine.begin() as conn:
        run = conn.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        if not run("""select 1 from information_schema.columns where table_schema='laya_shared'
                and table_name='employees' and column_name='archived_at'""").first():
            run("""alter table laya_shared.employees
                add column if not exists staff_number text,
                add column if not exists work_phone text,
                add column if not exists archived_at timestamptz,
                add column if not exists archive_was_active boolean""")
            run("""create unique index if not exists employee_staff_number
                on laya_shared.employees(tenant_id,lower(staff_number)) where staff_number is not null""")


def directory(db):
    # Keep archived identities separate from the assignable workspace directory.
    rows = sql(db, """
        select e.id,e.name,e.email,e.role,e.branch,e.department,e.team,e.xmin::text as "accountVersion",
            coalesce(e.login_alias,case when e.role=:admin then :username end,'') as username,
            e.staff_number as "staffNumber", e.work_phone as "workPhone", e.archived_at as "deletedAt",
            coalesce(m.active,true) as active, m.joined, m.employment, manager.name as manager,
            e.role<>:admin and e.id is distinct from
                (select min(id) from employees where role='MD') as "canDelete",
            (select id from employee_space where owner=e.id and kind='Photo'
                order by created desc,id desc limit 1) as "photoId"
        from employees e left join memberships m on m.employee=e.id
        left join employees manager on manager.id=m.manager
        order by lower(e.name),e.id
    """, admin=ADMIN, username=db.info["company"]["profile"]["username"]).mappings()
    return [dict(row) for row in rows]


def own_profile(db, uid):
    return dict(sql(db, """select staff_number as "staffNumber", work_phone as "workPhone"
        from employees where id=:uid""", uid=uid).mappings().one(),
        photoId=employee_space.photo_id(db, uid))


def require_current_employee(db, uid):
    check(not sql(db, "select archived_at from employees where id=:uid for update", uid=uid).scalar(),
          "Restore the employee before changing access.", 409)


def change_membership(db, target, restore):
    uid = target.id
    check(target.role != ADMIN and uid != sql(db, "select min(id) from employees where role='MD'").scalar(),
          "The company administrator and primary director are protected.")
    membership = db.get(enterprise.Membership, uid)
    if not membership:
        membership = enterprise.Membership(employee=uid, active=True)
        db.add(membership)
    if restore:
        membership.active = bool(target.archive_was_active)
        sql(db, "update employees set archived_at=null,archive_was_active=null where id=:uid", uid=uid)
        return "Restored employee"
    check(not sql(db, "select 1 from memberships where active and manager=:uid limit 1", uid=uid).first(),
          "Reassign active direct reports before deleting this employee.", 409)
    policies = sql(db, "select levels from review_policies where enabled").scalars()
    check(not any(uid in enterprise.reviewers(levels) for levels in policies),
          "Replace the employee in active approval policies first.", 409)
    pending = sql(db, "select snapshot,step from reviews where status='Pending'")
    check(not any(uid in enterprise.reviewers(row.snapshot["levels"][row.step:]) for row in pending),
          "Complete pending approvals before deleting this employee.", 409)
    sql(db, "update employees set archived_at=now(),archive_was_active=:active where id=:uid",
        uid=uid, active=membership.active)
    membership.active = False
    return "Deleted employee"


class BasicInfo(Address):
    name: str = Field(min_length=1, max_length=100)
    username: str = Field(max_length=100)
    staffNumber: str | None = Field(default=None, max_length=40)
    workPhone: str | None = Field(default=None, max_length=32)
    photo: str | None = Field(default=None, max_length=1400000)
    photoId: UUID | None = None


class AccountUpdate(Strict):
    id: int = Field(gt=0)
    version: str = Field(pattern=r"^[0-9]{1,12}$")
    password: SecretStr
    info: BasicInfo | None = None
    newPassword: SecretStr | None = None
    passwordMode: Literal["temporary", "permanent"] | None = None
    action: Literal["delete", "restore", "email"] | None = None


@app.put("/api/v1/employees")
def update_account(data: AccountUpdate, request: Request, user=Depends(company_admin), db=Depends(database)):
    check(sum(v is not None for v in (data.info, data.newPassword, data.action)) == 1
          and (not data.passwordMode or data.newPassword is not None), "Choose one account action.", 422)
    tid = db.info["tenant"]
    saas.lock(db, tid)
    if data.action in ("delete", "restore"):
        enterprise.serialize_directory(db)
    session = digest(request.cookies.get("laya", ""))
    # Recheck the session and the administrator password after waiting for any previous edit.
    admin = sql(db, """select e.password from employees e join sessions s on s.employee=e.id
        where e.id=:u and e.role=:role and s.digest=:session and s.expires>extract(epoch from now())
        for update of e""", u=user.id, role=ADMIN, session=session).first()
    check(admin, "Sign in again.", 401)
    bucket = f"account-editor/{tid}/{user.id}"
    limit(request, bucket, 5)
    check(matches(admin, data), "Check your current administrator password.")
    attempts.pop((bucket, request.client.host), None)

    target = sql(db, """select id,name,email,login_alias,role,xmin::text as version,
        staff_number,work_phone,archived_at,archive_was_active
        from employees where id=:uid for update""", uid=data.id).first()
    check(target, "Account unavailable.", 404)
    check(data.version == target.version, "Account changed. Refresh the list before editing.", 409)
    own = user.id == target.id
    info = data.info
    reset = data.newPassword is not None
    restore = data.action == "restore"
    check(restore == bool(target.archived_at), "Refresh the employee list and check the account status.", 409)
    temporary = reset and not own and data.passwordMode != "permanent"
    check(not (own and data.passwordMode == "temporary"), "Use Change password for your own account.", 422)
    invalidate = reset or data.action in ("delete", "restore")
    if data.action in ("delete", "restore"):
        check(not own, "You cannot delete your own account.")
        action = change_membership(db, target, restore)
    elif data.action == "email":
        check(not own and enterprise.active(db, data.id), "Choose an active employee.", 409)
        check(not target.email.lower().endswith(".invalid"), "Update the employee email address first.", 422)
        action = "Requested employee password reset email"
    elif info:
        check(info.name.isprintable(), "Enter a valid name.", 422)
        alias = info.username.lower() or None
        if target.role == ADMIN:
            fixed = target.login_alias or db.info["company"]["profile"]["username"]
            check(info.username == fixed, "The company administrator username is fixed.", 422)
            alias = target.login_alias
        elif alias:
            check(re.fullmatch(r"[a-z0-9][a-z0-9._-]{0,63}", alias),
                  "Use letters, numbers, dots, underscores or hyphens for the username.", 422)
            check(alias != db.info["company"]["profile"]["username"].lower(),
                  "That username is reserved for the company administrator.", 409)
        email = info.email.lower()
        invalidate = email != target.email or alias != target.login_alias
        number = target.staff_number if info.staffNumber is None else info.staffNumber or None
        phone = target.work_phone if info.workPhone is None else info.workPhone or None
        check(not number or number.isprintable(), "Enter a valid employee number.", 422)
        check(not phone or (re.fullmatch(r"[+]?[0-9() .-]+", phone) and 5 <= sum(c.isdigit() for c in phone) <= 18),
              "Enter a valid work phone number.", 422)
        check(invalidate or info.name != target.name or number != target.staff_number
              or phone != target.work_phone or info.photo is not None, "No changes to save.", 422)
        if info.photo is not None:
            employee_space.replace_photo(db, data.id, info.photo, info.photoId)
        try:
            sql(db, """update employees set name=:name,email=:email,login_alias=:alias,
                staff_number=:number,work_phone=:phone where id=:uid""",
                name=info.name, email=email, alias=alias, uid=data.id, number=number, phone=phone)
        except IntegrityError as exc:
            raise HTTPException(409, "That email, username or employee number is already in use.") from exc
        action = "Updated account details"
    else:
        new = data.newPassword.get_secret_value()
        check(12 <= len(new) <= 256 and new.strip() == new, "Use 12–256 characters without outer spaces.", 422)
        check(new != data.password.get_secret_value(), "Choose a password different from your administrator password.", 422)
        sql(db, "update employees set password=:value where id=:uid", value=hasher.hash(new), uid=data.id)
        action = "Changed own password" if own else (
            "Issued temporary password" if temporary else "Set permanent password")

    if invalidate:
        revoked = sql(db, """delete from sessions where employee=:uid and digest<>:keep
            returning digest""", uid=data.id, keep=session).scalars().all()
    log(db, user, f"{action} for account #{data.id}")
    db.flush()
    # Control tables have no workspace search path. Scope all writes to this authenticated tenant.
    sql(db, "reset role")
    sql(db, "set local search_path to public")
    identity = f"{tid}/{data.id}"
    if invalidate:
        if revoked:
            sql(db, "delete from laya_control.routes where tenant=:tid and token=any(:tokens)",
                tid=tid, tokens=revoked)
        sql(db, """update laya_control.codes set revoked=now()
            where tenant=:tid and employee=:uid and used is null and revoked is null""", tid=tid, uid=data.id)
        sql(db, """update laya_control.outbox set state='Cancelled', payload=null
            where tenant=:tid and state in ('Pending','Queued','Retrying','Failed')
            and token_hash in (select hash from laya_control.codes where tenant=:tid
                and employee=:uid and revoked is not null)""", tid=tid, uid=data.id)
    if data.action == "email":
        check(delivery.enabled(db), "Email is unavailable. Configure or test the mail service first.", 409)
        recipient = dict(saas.org(db, tid), employee=data.id, email=target.email, admin=target.name)
        saas.issue(db, recipient, "Reset")
    if reset:
        minimum = saas.prefs(db)["passwordMin"]
        check(len(new) >= minimum, f"Use at least {minimum} characters.", 422)
        if not temporary:
            sql(db, "delete from laya_control.password_change_required where identity=:i", i=identity)
        else:
            sql(db, """insert into laya_control.password_change_required(identity,expires_at)
                values(:i,now()+interval '7 days') on conflict(identity) do update
                set created=now(), expires_at=excluded.expires_at""", i=identity)
    saas.event(db, action, tid, data.id, actor=f"{tid}/{user.id}")
    db.commit()
    return {"ok": True, "temporary": temporary}
