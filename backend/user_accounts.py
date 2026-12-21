"""Company administrator edits for existing tenant accounts."""
import re

from fastapi import Depends, HTTPException, Request
from pydantic import Field, SecretStr
from sqlalchemy.exc import IntegrityError

from . import saas
from .main import app, attempts, database, digest, hasher, log
from .tenancy import ADMIN, Address, Strict, check, company_admin, limit, matches, sql


def directory(db):
    # Return a concurrency token for edits. Credentials never enter the directory.
    return [
        dict(row) for row in sql(db, """
            select id,name,email,role,branch,department,team,xmin::text as "accountVersion",
                coalesce(login_alias,case when role=:admin then :username end,'') as username
            from employees order by lower(name),id
        """, admin=ADMIN, username=db.info["company"]["profile"]["username"]).mappings()
    ]


class BasicInfo(Address):
    name: str = Field(min_length=1, max_length=100)
    username: str = Field(max_length=100)


class AccountUpdate(Strict):
    id: int = Field(gt=0)
    version: str = Field(pattern=r"^[0-9]{1,12}$")
    password: SecretStr
    info: BasicInfo | None = None
    newPassword: SecretStr | None = None


@app.put("/api/v1/employees")
def update_account(data: AccountUpdate, request: Request, user=Depends(company_admin), db=Depends(database)):
    check((data.info is None) != (data.newPassword is None), "Choose one account action.", 422)
    tid = db.info["tenant"]
    saas.lock(db, tid)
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

    target = sql(db, """select id,name,email,login_alias,role,xmin::text as version
        from employees where id=:uid for update""", uid=data.id).first()
    check(target, "Account unavailable.", 404)
    check(data.version == target.version, "Account changed. Refresh the list before editing.", 409)
    own = user.id == target.id
    info = data.info
    reset = data.newPassword is not None
    invalidate = reset
    if info:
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
        check(invalidate or info.name != target.name, "No changes to save.", 422)
        try:
            sql(db, """update employees set name=:name,email=:email,login_alias=:alias
                where id=:uid""", name=info.name, email=email, alias=alias, uid=data.id)
        except IntegrityError as exc:
            raise HTTPException(409, "That email or username is already in use.") from exc
        action = "Updated account details"
    else:
        new = data.newPassword.get_secret_value()
        check(12 <= len(new) <= 256 and new.strip() == new, "Use 12–256 characters without outer spaces.", 422)
        check(new != data.password.get_secret_value(), "Choose a password different from your administrator password.", 422)
        sql(db, "update employees set password=:value where id=:uid", value=hasher.hash(new), uid=data.id)
        action = "Changed own password" if own else "Issued temporary password"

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
    if reset:
        minimum = saas.prefs(db)["passwordMin"]
        check(len(new) >= minimum, f"Use at least {minimum} characters.", 422)
        if own:
            sql(db, "delete from laya_control.password_change_required where identity=:i", i=identity)
        else:
            sql(db, """insert into laya_control.password_change_required(identity,expires_at)
                values(:i,now()+interval '7 days') on conflict(identity) do update
                set created=now(), expires_at=excluded.expires_at""", i=identity)
    saas.event(db, action, tid, data.id, actor=f"{tid}/{user.id}")
    db.commit()
    return {"ok": True, "temporary": reset and not own}
