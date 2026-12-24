"""Platform management and account lifecycle."""

from datetime import date, datetime, timezone
import base64, hashlib, json, re, secrets, time, uuid
from uuid import UUID
from typing import Literal
from fastapi import Depends, Request, HTTPException, Response
from pydantic import Field, SecretStr
from sqlalchemy import select
from .main import (
    app,
    engine,
    Employee,
    Login,
    departments,
    hasher,
    digest,
    log,
    profile,
    ROOT,
)
from . import enterprise, access
from . import tenancy as t
from .tenancy import (
    sql,
    check,
    limit,
    platform,
    control,
    Strict,
    Address,
    OPTIONS,
    ADMIN,
)
from . import delivery as mail
from .delivery import event, enqueue


def prefs(db):
    return sql(db, "select settings from laya_control.preferences").scalar_one()


def lock(db, tenant):
    sql(db, "select pg_advisory_xact_lock(hashtext(:k))", k=str(tenant))


def licensed(db, tid, login=False):
    row = (
        sql(
            db,
            """select l.*, t.status, current_date between l.starts and coalesce(l.ends,'infinity'::date) as valid
     from laya_control.licenses l join laya_control.tenants t on l.tenant=t.id where tenant=:t""",
            t=tid,
        )
        .mappings()
        .first()
    )
    check(
        row
        and row["activated"]
        and row["status"] == "Active"
        and row["state"] == "Active"
        and row["valid"],
        "Workspace inactive or outside its license dates. Contact your administrator.",
        403 if login else 401,
    )
    check(not prefs(db)["maintenance"], "Scheduled maintenance in progress.", 503)
    return dict(row)


def quota(db, branch=None, employee=False):
    if "license" not in db.info:
        return
    lic = db.info["license"]
    lock(db, lic["tenant"])
    if employee:
        check(
            sql(db, "select count(*) from employees").scalar() < lic["seats"],
            "Licensed user limit reached.",
            409,
        )
    if branch:
        names = {u[0].casefold() for u in enterprise.units(db)}
        check(
            branch.strip().casefold() in names or len(names) < lic["branches"],
            "Licensed branch limit reached.",
            409,
        )


def storage(db, tenant):
    # Storage allowance covers uploaded documents and current branding.
    return sql(
        db,
        """select coalesce((select sum(octet_length(content)) from laya_shared.company_files where tenant_id=:t),0)
       +coalesce((select sum(octet_length(asset_profile::text)) from laya_shared.records where tenant_id=:t),0)
       +coalesce((select sum(octet_length(data::text)) from laya_shared.asset_store where tenant_id=:t and key not like 'job/%'),0)
       +coalesce((select octet_length(settings->'profile'->>'logo') from laya_shared.company_info where tenant_id=:t order by revision desc limit 1),0)""",
        t=tenant,
    ).scalar()


class Plan(Strict):
    name: str = Field(min_length=1, max_length=80)
    code: str = Field(pattern="^[A-Z][A-Z0-9_]{1,35}$")
    description: str = Field("", max_length=500)
    monthly: float = Field(ge=0, le=1e9)
    annual: float = Field(ge=0, le=1e9)
    currency: str = Field(pattern="^[A-Z]{3}$")
    seats: int = Field(ge=1, le=1000000)
    branches: int = Field(ge=1, le=100)
    storage: int = Field(ge=1, le=10000000)
    modules: list[str]
    restrictions: list[str] = []
    support: str = Field("", max_length=100)
    trial: int = Field(ge=1, le=365)
    days: int = Field(ge=1, le=36500)
    status: Literal["Active", "Inactive", "Archived"]


@app.put("/api/v1/platform/plans")
def plan(data: Plan, db=Depends(platform)):
    check(
        data.code != "LEGACY"
        and set(data.modules) <= set(OPTIONS)
        and set(data.restrictions) <= set(access.ACTIONS),
        "Invalid plan settings.",
        422,
    )
    sql(
        db,
        """insert into laya_control.plans(code,config) values(:code,cast(:v as jsonb))
        on conflict(code) do update set config=excluded.config,updated=now()""",
        code=data.code,
        v=data.model_dump_json(),
    )
    event(db, "Subscription plan updated", resource=data.code, summary=data.status)
    db.commit()
    return {"ok": True}


class Terms(Strict):
    plan: str
    kind: Literal[
        "Trial",
        "Monthly",
        "Quarterly",
        "Half-yearly",
        "Annual",
        "Multi-year",
        "Lifetime",
        "Custom",
    ]
    starts: date
    ends: date | None
    seats: int = Field(ge=1, le=1000000)
    branches: int = Field(ge=1, le=100)
    storage: int = Field(ge=1, le=10000000)
    modules: list[str]
    renew: bool = False
    remarks: str = Field("", max_length=800)


def terms(db, data):
    p = sql(
        db, "select config from laya_control.plans where code=:c for share", c=data.plan
    ).scalar()
    check(p and p["status"] == "Active", "Select an active subscription plan.", 422)
    check(
        data.modules and set(data.modules) <= set(p["modules"]) <= set(OPTIONS),
        "Choose licensed modules.",
        422,
    )
    check(
        all(getattr(data, k) <= p[k] for k in ("seats", "branches", "storage")),
        "Requested limits exceed the selected plan.",
        422,
    )
    check(
        data.starts.year >= 2000
        and (
            (data.kind == "Lifetime" and not data.ends)
            or (
                data.kind != "Lifetime"
                and data.ends
                and data.ends >= max(date.today(), data.starts)
            )
        ),
        "Check license dates.",
        422,
    )
    if data.ends:
        days = (data.ends - data.starts).days + 1
        limit = {
            "Trial": p["trial"],
            "Monthly": 31,
            "Quarterly": 92,
            "Half-yearly": 184,
            "Annual": 366,
        }.get(data.kind, p["days"])
        check(
            days <= min(limit, p["days"]),
            "Validity exceeds plan or license duration.",
            422,
        )
    else:
        check(data.plan != "FREE_TRIAL", "Trial plans require an expiry date.", 422)
    check(
        data.plan != "FREE_TRIAL" or data.kind == "Trial",
        "Select a trial license.",
        422,
    )
    return dict(
        **data.model_dump(exclude={"modules"}),
        modules=json.dumps(data.modules),
        restrictions=json.dumps(p["restrictions"]),
    )


class Organization(Address):
    requestId: UUID
    profile: dict[str, str]
    license: Terms
    send: bool = True


class Draft(Strict):
    id: UUID
    data: dict


@app.put("/api/v1/platform/drafts")
def draft(data: Draft, db=Depends(platform)):
    payload = json.dumps(data.data)
    check(
        len(payload) < 800000
        and not re.search(r'"[^"]*(password|secret|token)[^"]*"\s*:', payload, re.I),
        "Invalid draft.",
        422,
    )
    sql(
        db,
        "insert into laya_control.drafts(id,data) values(:i,cast(:p as jsonb)) on conflict(id) do update set data=excluded.data,updated=now()",
        i=data.id,
        p=payload,
    )
    event(db, "Draft saved", resource=data.id)
    db.commit()
    return {"ok": True}


SELECT = """select t.id,t.name,t.code,t.slug,t.created,t.status as lifecycle,l.plan,l.kind,l.starts,l.ends,l.state,l.activated,l.seats,l.branches,
 l.storage,l.modules,l.restrictions,l.remarks,l.renew,l.version,l.id as license_id,e.email,e.name as admin,e.id as employee,
 case when t.status<>'Active' then t.status when l.state<>'Active' then l.state
 when l.ends < current_date then 'Expired' when l.activated is null then 'Pending Activation'
 when l.starts>current_date then 'Scheduled' when l.kind='Trial' then 'Trial' else 'Active' end as status,
 (select count(*) from laya_shared.employees where tenant_id=t.id) as users,
 (select count(distinct branch) from (select tenant_id,branch from laya_shared.employees union all select tenant_id,branch from laya_shared.org_units) branches where tenant_id=t.id) as branch_count,
 (select state from laya_control.outbox where tenant=t.id and kind='Activation' order by id desc limit 1) as email_status
 from laya_control.tenants t join laya_control.licenses l on l.tenant=t.id
 join laya_shared.company_info c on c.tenant_id=t.id and c.revision=1
 join laya_shared.employees e on e.tenant_id=t.id and e.id=c.admin_id """


def org(db, tid):
    row = sql(db, SELECT + " where t.id=:t", t=tid).mappings().first()
    check(row, "Organization unavailable.", 404)
    return dict(row)


def issue(db, r, purpose="Activation", send=True):
    tid = r["id"]
    sql(
        db,
        """update laya_control.codes set revoked=now() where tenant=:t and purpose=:p and employee=:u
        and used is null and revoked is null""",
        t=tid,
        p=purpose,
        u=r["employee"],
    )
    sql(
        db,
        """update laya_control.outbox set state='Cancelled',payload=null where tenant=:t and state in ('Pending','Queued','Retrying','Failed')
      and token_hash in(select hash from laya_control.codes where tenant=:t and revoked is not null)""",
        t=tid,
    )
    raw = "ORG-" + secrets.token_hex(20).upper()
    minutes = 1440 if purpose == "Activation" else 30
    sql(
        db,
        """insert into laya_control.codes(hash,tenant,employee,purpose,expires) values(:h,:t,:u,:p,now()+make_interval(mins=>:m))""",
        h=digest(raw),
        t=tid,
        u=r["employee"],
        p=purpose,
        m=minutes,
    )
    event(db, purpose + " key generated", tid, r["employee"])
    if not send:
        return
    activation = purpose == "Activation"
    title = "Organization Account Activation" if activation else "Reset your password"
    details = (
        f"""Your organization account has been created.
Organization ID {tid}
Subscription {r['plan']}
License start {r['starts']}
License expiry {r['ends'] or 'Lifetime'}
"""
        if activation
        else "You requested a password reset. Ignore this email if you did not request it.\n"
    )
    if purpose == "Employee":
        title = "Employee app access"
        details = "Your employee app has been released. Use the key below to activate it and set your organization password.\n"
    body = f"""Dear {r['admin']},

{details}Organization {r['name']}
Organization code {r['code']}
Login email {r['email']}
{purpose} key {raw}

Use this key to set your password within {'24 hours' if activation else '30 minutes'}."""
    enqueue(
        db,
        purpose,
        r["email"],
        title + " – " + r["name"],
        body,
        tid,
        key=digest(raw),
        token=digest(raw),
        link=mail.BASE + "/#" + ("activate" if activation else "reset") + "/" + raw,
        button="Activate organization" if activation else "Reset password",
    )


def notify(db, r, kind, key=None):
    enqueue(
        db,
        kind,
        r["email"],
        kind + " · " + r["name"],
        f"{r['name']} ({r['code']})\n{kind}.\nPlan {r['plan']}\nValid from {r['starts']} through {r['ends'] or 'Lifetime'}.",
        r["id"],
        key=key,
        link=mail.BASE + "/org/" + r["code"] + "/login",
    )


@app.post("/api/v1/organizations")
def create(data: Organization, db=Depends(platform)):
    fingerprint = digest(json.dumps(data.model_dump(mode="json"), sort_keys=True))
    sql(db, "select pg_advisory_xact_lock(739125022)")
    prior = sql(
        db, "select * from laya_control.requests where id=:i", i=data.requestId
    ).first()
    if prior:
        check(prior.fingerprint == fingerprint, "Request already used.", 409)
        return org(db, prior.tenant)
    values = terms(db, data.license)
    p = data.profile.copy()
    required = "legal code type industry registration gst pan website description registered line1 country state district city postal official phone contact mobile first last adminMobile designation logo".split()
    for key in required:
        check(p.get(key, "").strip(), "Required field · " + key, 422)
    check(
        set(p) <= set(required + ["line2", "username"])
        and all(len(v) <= 500 for k, v in p.items() if k != "logo"),
        "Invalid profile fields.",
        422,
    )
    check(
        re.fullmatch(r"https?://[^\s/]+.*", p["website"])
        and re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", p["official"]),
        "Invalid website or company email.",
        422,
    )
    for k in ["phone", "mobile", "adminMobile"]:
        check(re.fullmatch(r"[+0-9 ()-]{7,24}", p[k]), "Check contact number.", 422)
    check(len(p["logo"]) <= 666700, "Image too large.", 422)
    try:
        img = base64.b64decode(p["logo"].split(",")[1], validate=True)
    except Exception:
        raise HTTPException(422, "Invalid logo.")
    check(
        img.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff"))
        or (img.startswith(b"RIFF") and img[8:12] == b"WEBP"),
        "Invalid logo.",
        422,
    )
    p.update(
        slug=p["code"],
        display=p["legal"],
        branch="HQ",
        department="Sales",
        username=p.get("username") or "admin",
        primary="#e41f07",
    )
    v = t.validate(
        dict(
            profile=p,
            business={},
            branches=[dict(name="HQ", code="HQ")],
            departments=departments,
            modules=data.license.modules,
            step=7,
        )
    )
    check(
        not sql(
            db,
            "select 1 from laya_control.tenants where code=:c or slug=:c",
            c=p["code"],
        ).first(),
        "Organization code already exists.",
        409,
    )
    tid = str(uuid.uuid4())
    sql(
        db,
        "insert into laya_control.tenants(id,code,slug,name,status) values(:t,:c,:c,:n,'Active')",
        t=tid,
        c=p["code"],
        n=p["legal"],
    )
    sql(
        db,
        """insert into laya_control.licenses(tenant,plan,kind,starts,ends,seats,branches,storage,modules,renew,remarks,restrictions)
     values(:t,:plan,:kind,:starts,:ends,:seats,:branches,:storage,cast(:modules as jsonb),:renew,:remarks,cast(:restrictions as jsonb))""",
        t=tid,
        **values,
    )
    sql(
        db,
        "insert into laya_control.requests values(:i,:t,:f)",
        i=data.requestId,
        t=tid,
        f=fingerprint,
    )
    sql(db, "delete from laya_control.drafts where id=:i", i=data.requestId)
    t.enter(db, tid)
    uid = t.provision(db, v, data.email.lower(), "!pending")
    sql(db, "reset role")
    sql(db, "set local search_path to public")
    r = org(db, tid)
    issue(db, r, send=data.send)
    enqueue(
        db,
        "Organization created",
        mail.SENDER,
        "Organization created · " + r["name"],
        f"Organization {r['name']} ({r['code']}) is awaiting activation.",
        tid,
        "created/" + tid,
    )
    event(db, "Organization created", tid, uid)
    event(db, "License generated", tid, r["license_id"], r["plan"])
    db.commit()
    return org(db, tid)


class Ticket(Strict):
    token: SecretStr
    code: str = Field("", max_length=40)


class Activate(Ticket):
    password: SecretStr
    confirm: SecretStr
    accept: bool


def get_code(db, data, request):
    limit(request, "activate", 30)
    h = digest(data.token.get_secret_value().strip())
    item = sql(
        db,
        "select * from laya_control.codes where hash=:h and expires>now() and used is null and revoked is null for update",
        h=h,
    ).first()
    error = "Invalid, expired or previously used key. Request a new one."
    check(item, error, 410)
    r = org(db, item.tenant)
    check(not data.code or data.code.lower() == r["code"], error, 410)
    check(
        r["lifecycle"] == "Active"
        and r["state"] == "Active"
        and r["starts"] <= date.today()
        and (not r["ends"] or r["ends"] >= date.today()),
        "License is inactive or outside its validity period.",
        403,
    )
    check((item.purpose == "Activation") == (not r["activated"]), error, 410)
    u = sql(
        db,
        "select name,email from laya_shared.employees where tenant_id=:t and id=:u",
        t=item.tenant,
        u=item.employee,
    ).first()
    return item, r, u


@app.post("/api/v1/activation/validate")
def validate_code(data: Ticket, request: Request, db=Depends(control)):
    item, r, u = get_code(db, data, request)
    return dict(
        name=r["name"],
        code=r["code"],
        purpose=item.purpose,
        admin=u.name,
        email=u.email[0] + "***@" + u.email.split("@")[-1],
        minimum=prefs(db)["passwordMin"],
    )


@app.post("/api/v1/activation/activate")
def activate(data: Activate, request: Request, db=Depends(control)):
    item, r, u = get_code(db, data, request)
    password = data.password.get_secret_value()
    check(
        data.accept
        and password == data.confirm.get_secret_value()
        and prefs(db)["passwordMin"] <= len(password) <= 256,
        "Accept the terms and check both passwords.",
        422,
    )
    check(data.code.lower() == r["code"], "Check your organization code.", 422)
    tid = r["id"]
    sql(db, "update laya_control.codes set used=now() where hash=:h", h=item.hash)
    if item.purpose == "Activation":
        check(
            sql(
                db,
                """update laya_control.licenses set activated=now(),updated=now(),version=version+1 where tenant=:t and activated is null
          and state='Active' and exists(select 1 from laya_control.tenants where id=:t and status='Active') returning id""",
                t=tid,
            ).first(),
            "Activation unavailable.",
            409,
        )
        notify(db, r, "Activation successful")
    else:
        enqueue(
            db,
            "Password changed",
            u.email,
            "Password changed",
            "Your password has been changed. Contact support if you did not request this change.",
            tid,
        )
    event(db, item.purpose + " completed", tid, item.employee, actor=str(item.employee))
    # A completed email reset or activation replaces any temporary administrator-issued password.
    sql(db, "delete from laya_control.password_change_required where identity=:i",
        i=f"{tid}/{item.employee}")
    t.enter(db, tid)
    user = db.get(Employee, item.employee)
    check(user and enterprise.active(db, user.id), "Account unavailable.", 403)
    if item.purpose == "Employee":
        check(
            "Employee app" in r["modules"]
            and "Employee app" in t.settings(db)["modules"]
        )
        check(
            sql(
                db,
                "update mobile_grants set state='Active',updated=now() where employee=:u and state='Invitation pending' returning employee",
                u=user.id,
            ).first(),
            "Invitation unavailable.",
            409,
        )
    user.password = hasher.hash(password)
    db.query(Login).filter(Login.employee == user.id).delete()
    log(db, user, item.purpose + " completed")
    db.commit()
    return {"code": r["code"]}


class Forgot(Address):
    workspace: str


@app.post("/api/v1/password/forgot")
def forgot(data: Forgot, request: Request, db=Depends(control)):
    limit(request, "forgot", 5)
    check(mail.enabled(db), "Email is unavailable. Contact your administrator.", 409)
    tid = t.tenant(db, data.workspace)
    if tid:
        lock(db, tid)
        r = org(db, tid)
        emp = sql(
            db,
            "select id,name,email from laya_shared.employees where tenant_id=:t and email=:e and archived_at is null",
            t=tid,
            e=data.email.lower(),
        ).first()
        if emp and r["status"] in ("Active", "Trial"):
            r.update(employee=emp.id, email=emp.email, admin=emp.name)
            issue(db, r, "Reset")
            db.commit()
    return {"ok": True}


def lifecycle(db, tid, state, reason=""):
    lock(db, tid)
    r = org(db, tid)
    if state == r["lifecycle"]:
        return r
    check(
        r["lifecycle"] != "Archived",
        "Archive recovery requires a validated restore.",
        409,
    )
    if state == "Active":
        check(
            r["state"] == "Active"
            and r["starts"] <= date.today()
            and (not r["ends"] or r["ends"] >= date.today()),
            "Renew or reactivate the license first.",
            409,
        )
    sql(db, "update laya_control.tenants set status=:s where id=:t", s=state, t=tid)
    sql(db, "delete from laya_control.routes where tenant=:t", t=tid)
    if state != "Active":
        sql(
            db,
            "update laya_control.codes set revoked=now() where tenant=:t and used is null and revoked is null",
            t=tid,
        )
    title = "Organization " + ("reactivated" if state == "Active" else state.lower())
    event(db, title, tid, tid, reason)
    notify(db, r, title)
    db.commit()
    return org(db, tid)


class Reason(Strict):
    reason: str = Field("", max_length=250)


@app.post("/api/v1/organizations/{id}/suspend")
def suspend(id: UUID, data: Reason, db=Depends(platform)):
    check(data.reason, "Provide a reason for suspension.", 422)
    return lifecycle(db, id, "Suspended", data.reason)


@app.post("/api/v1/organizations/{id}/reactivate")
def resume(id: UUID, db=Depends(platform)):
    return lifecycle(db, id, "Active")


@app.post("/api/v1/organizations/{id}/archive")
def archive(id: UUID, db=Depends(platform)):
    return lifecycle(db, id, "Archived")


@app.post("/api/v1/organizations/{id}/resend-activation")
@app.post("/api/v1/licenses/{id}/regenerate-activation")
def resend(id: UUID, request: Request, db=Depends(platform)):
    limit(request, "regenerate", 10)
    lock(db, id)
    r = org(db, id)
    check(
        r["status"] == "Pending Activation",
        "Only pending organizations can receive activation keys.",
        409,
    )
    issue(db, r)
    db.commit()
    return org(db, id)


class Renewal(Terms):
    version: int


@app.post("/api/v1/licenses/{id}/renew")
@app.post("/api/v1/licenses/{id}/extend")
def renew(id: UUID, data: Renewal, db=Depends(platform)):
    lock(db, id)
    r = org(db, id)
    check(
        r["lifecycle"] != "Archived" and r["state"] != "Revoked",
        "Archived or revoked.",
        409,
    )
    values = terms(db, Terms(**data.model_dump(exclude={"version"})))
    check(
        r["users"] <= data.seats
        and r["branch_count"] <= data.branches
        and storage(db, id) <= data.storage * 1048576,
        "Current usage exceeds the new limits.",
        409,
    )
    check(
        sql(
            db,
            """update laya_control.licenses set version=version+1,updated=now(),starts=:starts,ends=:ends,plan=:plan,kind=:kind,
      seats=:seats,branches=:branches,storage=:storage,modules=cast(:modules as jsonb),restrictions=cast(:restrictions as jsonb),renew=:renew,remarks=:remarks
      where tenant=:id and version=:version returning id""",
            id=id,
            version=data.version,
            **values,
        ).first(),
        "License changed. Refresh first.",
        409,
    )
    # Synchronize enabled modules without editing records or re-enabling locally disabled modules.
    old = sql(
        db,
        "select * from laya_shared.company_info where tenant_id=:t order by revision desc limit 1 for update",
        t=id,
    ).first()
    cfg = old.settings
    cfg["modules"] = [
        k for k in data.modules if k in cfg["modules"] or k not in r["modules"]
    ]
    sql(
        db,
        "insert into laya_shared.company_info(tenant_id,admin_id,revision,settings) values(:t,:u,:v,cast(:s as jsonb))",
        t=id,
        u=old.admin_id,
        v=old.revision + 1,
        s=json.dumps(cfg),
    )
    event(
        db,
        "License renewed",
        id,
        r["license_id"],
        data.plan + " · " + str(data.ends) + " · " + ", ".join(data.modules),
    )
    r = org(db, id)
    notify(db, r, "License renewed")
    db.commit()
    return r


@app.post("/api/v1/licenses/{id}/{action}")
def license_action(
    id: UUID, action: Literal["suspend", "reactivate", "revoke"], db=Depends(platform)
):
    lock(db, id)
    r = org(db, id)
    state = {"suspend": "Suspended", "reactivate": "Active", "revoke": "Revoked"}[
        action
    ]
    check(
        r["state"] != "Revoked"
        and r["lifecycle"] != "Archived"
        and state != r["state"],
        "License transition unavailable.",
        409,
    )
    if state == "Active":
        check(
            not r["ends"] or r["ends"] >= date.today(), "Renew the license first.", 409
        )
    sql(
        db,
        "update laya_control.licenses set state=:s,version=version+1,updated=now() where tenant=:t",
        t=id,
        s=state,
    )
    sql(db, "delete from laya_control.routes where tenant=:t", t=id)
    if state != "Active":
        sql(
            db,
            "update laya_control.codes set revoked=now() where tenant=:t and used is null",
            t=id,
        )
    event(db, "License " + state, id, r["license_id"])
    notify(db, r, "License " + state)
    db.commit()
    return org(db, id)


class Rename(Strict):
    name: str = Field(min_length=1, max_length=100)


@app.patch("/api/v1/organizations/{id}")
def rename(id: UUID, data: Rename, db=Depends(platform)):
    lock(db, id)
    r = org(db, id)
    check(r["lifecycle"] != "Archived", "Archived.", 409)
    sql(db, "update laya_control.tenants set name=:n where id=:t", n=data.name, t=id)
    old = sql(
        db,
        "select * from laya_shared.company_info where tenant_id=:t order by revision desc limit 1 for update",
        t=id,
    ).first()
    cfg = old.settings
    cfg["profile"]["display"] = data.name
    sql(
        db,
        "insert into laya_shared.company_info(tenant_id,admin_id,revision,settings) values(:t,:u,:v,cast(:s as jsonb))",
        t=id,
        u=old.admin_id,
        v=old.revision + 1,
        s=json.dumps(cfg),
    )
    event(db, "Organization updated", id, id)
    r = org(db, id)
    notify(db, r, "Organization updated")
    db.commit()
    return r


def activity(db, tid=None):
    return [
        dict(row)
        for row in sql(
            db,
            "select * from laya_control.activity "
            + ("where tenant=:t " if tid else "")
            + "order by id desc limit 500",
            **({"t": tid} if tid else {}),
        ).mappings()
    ]


@app.get("/api/v1/organizations/{id}/users")
def users(id: UUID, db=Depends(platform)):
    org(db, id)
    rows = (
        sql(
            db,
            """select e.id,e.name,e.email,e.role,e.department,e.branch,coalesce(m.active,true) active,
        (select max(expires) from laya_shared.sessions s where s.tenant_id=e.tenant_id and s.employee=e.id and expires>extract(epoch from now()) and exists(select 1 from laya_control.routes r where r.token=s.digest and r.tenant=e.tenant_id)) session_until
        from laya_shared.employees e left join laya_shared.memberships m on m.tenant_id=e.tenant_id and m.employee=e.id
        where e.tenant_id=:t order by e.id""",
            t=id,
        )
        .mappings()
        .all()
    )
    event(db, "User directory viewed", id)
    db.commit()
    return [dict(r) for r in rows]


@app.post("/api/v1/organizations/{id}/users/{uid}/logout")
def logout_user(id: UUID, uid: int, db=Depends(platform)):
    sql(
        db,
        "delete from laya_shared.sessions where tenant_id=:t and employee=:u",
        t=id,
        u=uid,
    )
    event(db, "Sessions revoked", id, uid)
    db.commit()
    return {"ok": True}


@app.get("/api/v1/organizations/{id}/audit-logs")
def audit(id: UUID, db=Depends(platform)):
    return activity(db, id)


@app.get("/api/v1/organizations/{id}")
@app.get("/api/v1/licenses/{id}")
def details(id: UUID, db=Depends(platform)):
    r = org(db, id)
    r.update(
        usage=storage(db, id),
        settings=sql(
            db,
            "select settings from laya_shared.company_info where tenant_id=:t order by revision desc limit 1",
            t=id,
        ).scalar(),
        audit=activity(db, id),
        businessEvents=[
            dict(x)
            for x in sql(
                db,
                "select actor,action,at from laya_shared.audit where tenant_id=:t order by id desc limit 150",
                t=id,
            ).mappings()
        ],
        roles=[
            dict(x)
            for x in sql(
                db,
                "select code,config from laya_shared.access_profiles where tenant_id=:t",
                t=id,
            ).mappings()
        ],
    )
    r["people"] = users(id, db)
    return r


@app.get("/api/v1/organizations")
@app.get("/api/v1/licenses")
def organizations(db=Depends(platform)):
    return [
        dict(row) for row in sql(db, SELECT + " order by t.created desc").mappings()
    ]


class Preferences(Strict):
    maintenance: bool
    retention: int = Field(ge=1, le=365)
    schedule: bool
    reminders: bool
    mailAlerts: bool = True
    passwordMin: int = Field(ge=12, le=64)
    sessionHours: int = Field(ge=1, le=24)
    title: str = Field(min_length=1, max_length=60)


@app.put("/api/v1/platform/preferences")
def preferences(data: Preferences, db=Depends(platform)):
    sql(
        db,
        "update laya_control.preferences set settings=cast(:v as jsonb)",
        v=data.model_dump_json(),
    )
    event(db, "Platform settings changed", summary=data.model_dump_json())
    db.commit()
    return prefs(db)


@app.get("/api/v1/admin/dashboard/overview")
def overview(db=Depends(platform)):
    return dict(
        organizations=organizations(db),
        modules=OPTIONS,
        actions=access.ACTIONS,
        plans=[
            r.config
            for r in sql(db, "select config from laya_control.plans order by code")
        ],
        drafts=[
            dict(x)
            for x in sql(
                db, "select * from laya_control.drafts order by updated desc"
            ).mappings()
        ],
        audit=activity(db),
        email=mail.status(db),
        queue=mail.queue(db),
        counts=dict(
            sql(
                db, "select state,count(*) from laya_control.outbox group by state"
            ).all()
        ),
        activeUsers=sql(
            db,
            """select count(distinct (s.tenant_id,s.employee)) from laya_shared.sessions s join laya_control.routes r on r.token=s.digest and r.tenant=s.tenant_id
        where least(s.expires,r.expires)>extract(epoch from now())""",
        ).scalar(),
        settings=prefs(db),
        platformContact=sql(db,"select email from laya_control.platform where id=1").scalar(),
        backups=[
            dict(r)
            for r in sql(
                db, "select * from laya_control.backups order by created desc limit 100"
            ).mappings()
        ],
    )


import pyotp


def authenticate(db, identifier, valid, otp, tid=None):
    row = sql(
        db,
        """insert into laya_control.security(identity) values(:i) on conflict(identity) do update set identity=excluded.identity
        returning *,locked_until>now() locked""",
        i=identifier,
    ).first()
    if row.locked:
        raise HTTPException(429, "Account locked. Try again in 15 minutes.")
    if valid and row.confirmed:
        if not otp:
            raise HTTPException(403, "Enter your authenticator code.")
        step = int(time.time() // 30)
        valid = (not row.last_step or step > row.last_step) and pyotp.TOTP(
            mail.unseal(row.seed)
        ).verify(otp)
    if not valid:
        n = 1 if row.locked_until else row.failures + 1
        sql(
            db,
            "update laya_control.security set failures=:n,locked_until=case when :n>=5 then now()+interval '15 minutes' end where identity=:i",
            i=identifier,
            n=n,
        )
        event(
            db,
            "Login blocked" if n >= 5 else "Login failed",
            tid,
            result="Denied",
            actor=identifier,
        )
        db.commit()
        raise HTTPException(403, "Check your credentials and authenticator code.")
    sql(
        db,
        "update laya_control.security set failures=0,locked_until=null,last_step=:s where identity=:i",
        i=identifier,
        s=int(time.time() // 30) if row.confirmed else None,
    )
    event(db, "Signed in", tid, actor=identifier)


class Factor(Strict):
    password: SecretStr
    otp: str = ""


@app.post("/api/v1/security/authenticator")
def factor(data: Factor, request: Request, db=Depends(control)):
    limit(request, "totp", 8)
    session = digest(request.cookies.get("laya", ""))
    u = sql(
        db,
        """select e.id,e.email,e.password,r.tenant from laya_control.routes r join laya_shared.sessions s
        on r.tenant=s.tenant_id and s.digest=r.token join laya_shared.employees e on e.id=s.employee and e.tenant_id=r.tenant
        where r.token=:k and least(r.expires,s.expires)>extract(epoch from now())""",
        k=session,
    ).first()
    check(u and t.matches(u, data), "Check your current password.")
    licensed(db, u.tenant)
    identity = str(u.tenant) + "/" + str(u.id)
    row = sql(
        db,
        "select * from laya_control.security where identity=:i for update",
        i=identity,
    ).first()
    check(row and not row.confirmed, "Authenticator already enabled.", 409)
    if data.otp:
        check(
            row.seed and pyotp.TOTP(mail.unseal(row.seed)).verify(data.otp),
            "Invalid authenticator code.",
            422,
        )
        sql(
            db,
            "update laya_control.security set confirmed=true,last_step=:s where identity=:i",
            i=identity,
            s=int(time.time() // 30),
        )
        event(db, "Authenticator enabled", u.tenant, actor=identity)
        db.commit()
        return {"enabled": True}
    seed = pyotp.random_base32()
    sql(
        db,
        "update laya_control.security set seed=:s where identity=:i",
        s=mail.seal(seed),
        i=identity,
    )
    db.commit()
    return {"setup": seed}
