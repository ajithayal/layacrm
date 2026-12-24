"""Tenant-scoped governance, beneficiary requests and archived asset protections."""

import json, os, re
from datetime import datetime, timezone, timedelta
from uuid import UUID, uuid4

from fastapi import Depends
from pydantic import Field
from sqlalchemy.exc import IntegrityError
from . import (
    access,
    asset_profiles as ap,
    enterprise,
    hardware as hw,
    mobile,
    saas,
    tenancy,
    operations,
)
from .main import app, current, database, Employee, Record, log, now
from .tenancy import Strict, sql, check

KIND = "IT assets"


class Policy(Strict):
    version: int = 0
    onboarding: bool = False
    publish: bool = True
    labels: bool = True
    purge: bool = False
    retention: int = Field(default=90, ge=30, le=3650)
    simulation: bool = True
    events: bool = True
    issueNotifications: bool = False
    domains: str = Field(default="", max_length=500)
    google: bool = False
    microsoft: bool = False
    approvalSubject: str = Field(
        default="Laptop request {reference} approved",
        min_length=1,
        max_length=140,
        pattern=r"^[^\r\n]+$",
    )
    approvalBody: str = Field(
        default="Your request was approved. Open My Assets for updates.",
        min_length=1,
        max_length=1500,
    )


def policy(db):
    return Policy(**(hw.read(db, "governance") or {}))


def admin(db, u):
    check(db.info.get("tenant") and u.role == tenancy.ADMIN)


def enabled(db, action="View"):
    check(
        db.info.get("tenant")
        and KIND in db.info["enabled"]
        and not {"View", action}.intersection(db.info["license"]["restrictions"])
    )


def change(db, u, kind):
    cfg = policy(db)
    check(getattr(cfg, kind), "Publishing is disabled in Asset Governance.", 403)


@app.get("/api/v1/governance")
def setup(u=Depends(current), db=Depends(database)):
    from .business_mail import SERVICES, REDIRECT
    from .business_queue import enabled as dispatch_enabled

    admin(db, u)
    items = sql(
        db,
        """select data,changed from asset_store where key like 'business/mail/%' order by changed desc limit 100""",
    )
    events = sql(
        db,
        """select action,at from audit where action like 'Asset governance%' or action like 'Mailbox %' or action like 'Permanent removal%' order by id desc limit 100""",
    )
    return dict(
        policy=policy(db),
        dispatch=dispatch_enabled(),
        redirect=REDIRECT,
        service=(hw.read(db, "business/service") or {}).get("email"),
        lab=qa(db),
        configured=[p for p in SERVICES if hw.read(db, "business/client/" + p)],
        allowSetup=not qa(db) and REDIRECT.startswith("https://"),
        mail=[dict(**x.data, at=x.changed) for x in items],
        events=[dict(x) for x in events.mappings()],
    )


@app.put("/api/v1/governance")
def configure(data: Policy, u=Depends(current), db=Depends(database)):
    admin(db, u)
    saas.lock(db, db.info["tenant"])
    check(
        data.version == policy(db).version, "Settings changed. Reopen the panel.", 409
    )
    data.domains = data.domains.lower().replace(" ", "")
    check(
        not data.domains
        or all(
            re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", x) for x in data.domains.split(",")
        ),
        "Enter comma-separated domains.",
        422,
    )
    data.version += 1
    hw.store(db, u, "governance", data.model_dump())
    log(db, u, f"Asset governance updated v{data.version}")
    db.commit()
    return data


def qa(db):
    return (
        db.get_bind().url.database.startswith("qa_ui_")
        and os.getenv("CRM_QA_MAIL") == "simulate"
    )


class Preference(Strict):
    provider: str = ""
    email: str = Field(default="", max_length=254)
    notifications: bool = True
    issueNotifications: bool = True
    action: str


@app.get("/api/v1/work-mail")
def contact(u=Depends(current), db=Depends(database)):
    check(db.info.get("tenant"))
    cfg = policy(db)
    return dict(
        profile=hw.read(db, f"business/contact/{u.id}") or {"notifications": True},
        providers=[
            k for k, v in [("Microsoft 365", cfg.microsoft), ("Gmail", cfg.google)] if v
        ],
        simulation=cfg.simulation,
        lab=qa(db),
    )


@app.post("/api/v1/work-mail")
def mailbox(data: Preference, u=Depends(current), db=Depends(database)):
    check(db.info.get("tenant"))
    saas.lock(db, db.info["tenant"])
    cfg = policy(db)
    key = f"business/contact/{u.id}"
    p = hw.read(db, key) or {"notifications": True}
    if data.action == "preferences":
        p["notifications"] = data.notifications
    elif data.action == "issuePreferences":
        p["issueNotifications"] = data.issueNotifications
    elif data.action == "disconnect":
        p["provider"] = ""
        sql(
            db,
            "delete from asset_store where key in (:g,:s)",
            g=f"business/grant/{u.id}",
            s=f"business/start/{u.id}",
        )
    elif data.action == "simulate":
        # Test identity is always the disposable user's own seeded email.
        email = u.email.lower()
        check(
            qa(db)
            and cfg.simulation
            and email.endswith("@example.org")
            and email == data.email.lower()
        )
        check(
            email.split("@")[-1] in cfg.domains.split(",")
            and data.provider in contact(u, db)["providers"],
            "Provider or domain not enabled.",
            422,
        )
        p.update(email=email, provider=data.provider, simulated=True)
    else:
        check(
            False, "Delegated authorization unavailable. No mailbox was connected.", 409
        )
    hw.store(db, u, key, p)
    log(db, u, "Mailbox " + data.action)
    db.commit()
    return p


def enqueue(db, u, recipient, ref, retry=None, *, system=False):
    cfg = policy(db)
    if system and not cfg.issueNotifications:
        return
    sender = (
        hw.read(db, "business/service" if system else f"business/contact/{u.id}") or {}
    )
    target = hw.read(db, f"business/contact/{recipient}") or {}
    status = "Pending"
    if (not system and not cfg.events) or not target.get(
        "issueNotifications" if system else "notifications", True
    ):
        status = "Disabled"
    elif not sender.get("provider"):
        status = "Disconnected"
    elif not target.get("email"):
        status = "Recipient unverified"
    elif sender["provider"] not in contact(u, db)["providers"] or any(
        x.get("email", "").split("@")[-1] not in cfg.domains.split(",")
        for x in (target, sender)
    ):
        status = "Policy blocked"
    elif (
        cfg.simulation
        and qa(db)
        and sender.get("simulated")
        and target.get("simulated")
    ):
        status = "Simulated"
    else:
        grant = sender if system else hw.read(db, f"business/grant/{u.id}") or {}
        client = hw.read(db, "business/client/" + sender["provider"]) or {}
        status = (
            "Pending"
            if (
                not cfg.simulation
                and grant.get("sealed")
                and grant.get("revision") == client.get("revision")
                and grant.get("email") == sender.get("email")
            )
            else "Reconnect required"
        )
    key = f"business/mail/{ref}/" + ("issued" if system else "approved")
    if retry is not None:
        check(
            retry["sender"] == sender.get("email")
            and retry["recipient"] == target.get("email"),
            "Mailbox changed. Review the sender and recipient.",
            409,
        )
        check(
            status in ("Simulated", "Pending"),
            "Resolve the mailbox issue before retrying.",
            409,
        )
        retry.pop("reason", None)
        retry.update(status=status, attempts=retry["attempts"] + 1)
        hw.store(db, u, key, retry)
        log(db, u, "Mailbox retry " + status + " " + str(ref))
        return
    # Tenant-scoped insert only. No business event is sent by the activation worker.
    sql(
        db,
        """insert into asset_store(key,actor,data) values(:k,:u,cast(:v as jsonb)) on conflict do nothing""",
        k=key,
        u=u.id,
        v=json.dumps(
            dict(
                sender=sender.get("email"),
                senderId=None if system else u.id,
                recipientId=recipient,
                attempts=1,
                subject=(
                    "Asset issued"
                    if system
                    else cfg.approvalSubject.replace("{reference}", str(ref))
                ),
                body=(
                    "Open My Assets to review and acknowledge your device."
                    if system
                    else cfg.approvalBody.replace("{reference}", str(ref))
                ),
                actor="Asset service" if system else u.name,
                recipient=target.get("email"),
                event="Asset issued" if system else "Laptop request approved",
                status=status,
                ref=str(ref),
            )
        ),
    )
    log(
        db,
        u,
        ("Mailbox issue " if system else "Mailbox approval ") + status + " " + str(ref),
    )


class Retry(Strict):
    ref: UUID


@app.post("/api/v1/governance/retry")
def retry_approval(data: Retry, u=Depends(current), db=Depends(database)):
    admin(db, u)
    saas.lock(db, db.info["tenant"])
    key = f"business/mail/{data.ref}/approved"
    row = sql(
        db, "select data from asset_store where key=:k for update", k=key
    ).scalar()
    check(
        row
        and row.get("senderId")
        and row["status"] in ("Disconnected", "Reconnect required", "Policy blocked")
        and row["attempts"] < 4,
        "This event cannot be retried.",
        409,
    )
    sender = db.get(Employee, row["senderId"])
    check(
        sender
        and enterprise.active(db, sender.id)
        and enterprise.active(db, row["recipientId"]),
        "Account unavailable.",
        409,
    )
    enqueue(db, sender, row["recipientId"], data.ref, row)
    log(db, u, "Mailbox retry requested " + str(data.ref))
    db.commit()
    return {"ok": True}


def role(db, u):
    from .people_settings import designation_name

    if u.role == "Manager":
        return "Manager"
    if u.role in ("Team Member", "Team Leader"):
        if designation_name(db.info["company"], u.id) == "Team Coordinator" or any(
            x[2] == "Team Coordinator" for x in access.effective(db, u)
        ):
            return "Team Coordinator"
        if u.role == "Team Leader":
            return u.role
    return ""


def responsible(db, u):
    m = db.get(enterprise.Membership, u.id)
    boss = db.get(Employee, m.manager) if m and m.manager else None
    return (
        boss
        if boss
        and boss.role == "Manager"
        and enterprise.active(db, boss.id)
        and (boss.branch, boss.department) == (u.branch, u.department)
        else None
    )


def group(db, u):
    enabled(db)
    check(policy(db).onboarding and mobile.allowed(db) and role(db, u))
    mobile.grant(db, u)
    return [
        dict(id=p.id, name=p.name)
        for p in db.query(Employee).filter_by(
            branch=u.branch, department=u.department, role="Team Member"
        )
        if p.id != u.id
        and (u.role == "Manager" or p.team == u.team)
        and enterprise.active(db, p.id)
        and sql(
            db,
            "select 1 from mobile_grants where employee=:e and state='Active'",
            e=p.id,
        ).scalar()
    ]


@app.get("/api/v1/assets/team")
def requests(u=Depends(current), db=Depends(database)):
    people = group(db, u)
    boss = responsible(db, u)
    rows = sql(
        db,
        """select r.id,r.employee,r.summary,r.status,e.name,r.details->'version' as version,r.details->>'reason' as reason,r.details->>'requester'=:me as mine
        from mobile_reports r join employees e on e.id=r.employee where r.kind='Request New Asset'
        and (r.details->>'requester'=:me or r.details->>'approver'=:me) order by r.at desc""",
        me=str(u.id),
    )
    return dict(
        people=people,
        route="Asset Manager" if u.role == "Manager" else boss.name if boss else None,
        rows=[
            dict(x)
            for x in rows.mappings()
            if x.mine
            or (u.role == "Manager" and x.employee in {p["id"] for p in people})
        ],
    )


class Request(Strict):
    beneficiary: int
    summary: str = Field(min_length=3, max_length=500)


@app.post("/api/v1/assets/team")
def submit(data: Request, u=Depends(current), db=Depends(database)):
    enabled(db, "Create")
    saas.lock(db, db.info["tenant"])
    check(data.beneficiary in [p["id"] for p in group(db, u)])
    direct = u.role == "Manager"
    boss = responsible(db, u)
    check(direct or boss, "No responsible manager is assigned. Contact HR.", 409)
    check(
        not sql(
            db,
            """select 1 from mobile_reports where employee=:e and kind='Request New Asset'
        and status in ('Pending','Approved','Issued') and details->>'category'='Laptop'""",
            e=data.beneficiary,
        ).scalar(),
        "A laptop request is already open for this employee.",
        409,
    )
    ref = uuid4()
    info = dict(
        requester=u.id,
        category="Laptop",
        approver=u.id if direct else boss.id,
        version=1,
    )
    sql(
        db,
        """insert into mobile_reports(id,employee,kind,summary,status,reviewer,details)
        values(:r,:e,'Request New Asset',:s,:status,:reviewer,cast(:details as jsonb))""",
        r=ref,
        e=data.beneficiary,
        s="Laptop · " + data.summary,
        status="Approved" if direct else "Pending",
        reviewer=u.id if direct else None,
        details=json.dumps(info),
    )
    log(db, u, "Submitted onboarding " + str(ref))
    db.commit()
    return {"id": ref}


class Approval(Strict):
    approve: bool
    reason: str = Field(min_length=2, max_length=500)
    version: int


@app.post("/api/v1/assets/team/{ref}")
def review(ref: UUID, data: Approval, u=Depends(current), db=Depends(database)):
    enabled(db, "Approve")
    check(u.role == "Manager")
    row = sql(
        db,
        """select employee,status,details from mobile_reports where id=:r and kind='Request New Asset'
        and details->>'approver'=:me and details ? 'requester' for update""",
        r=ref,
        me=str(u.id),
    ).first()
    check(
        row
        and row.employee in [p["id"] for p in group(db, u)]
        and row.details["requester"] != u.id
    )
    requester = db.get(Employee, row.details["requester"])
    check(
        requester
        and enterprise.active(db, requester.id)
        and responsible(db, requester) == u
    )
    check(
        row.status == "Pending" and data.version == row.details["version"],
        "Request already processed.",
        409,
    )
    sql(
        db,
        "update mobile_reports set details=details||cast(:j as jsonb) where id=:r",
        j=json.dumps(dict(version=data.version + 1)),
        r=ref,
    )
    if data.approve:
        enqueue(db, u, requester.id, ref)
    return mobile.record_decision(
        mobile.Decision(
            id=ref, kind="reports", result="Approved" if data.approve else "Rejected"
        ),
        u,
        db,
        data.reason,
    )


def issuer(db, u):
    from .handover import require_issuer

    require_issuer(db, u)


@app.get("/api/v1/assets/repair-queue")
def repairs(u=Depends(current), db=Depends(database)):
    issuer(db, u)
    check(access.allowed(db, u, KIND, "Notes"))
    return [
        dict(r)
        for r in sql(
            db,
            """select m.id,m.summary,m.details,m.at,e.name,r.asset->>'tag' as tag
       from mobile_reports m join employees e on m.employee=e.id join records r on r.id::text=m.details->>'asset'
       where m.kind='IT Support' and m.details->>'direct'='true' and m.employee<>:u
       and r.kind='IT assets' and not exists(select 1 from archived_records where record=r.id)
       order by m.at desc""",
            u=u.id,
        ).mappings()
    ]


@app.post("/api/v1/assets/repair-queue")
def service(data: mobile.TicketUpdate, u=Depends(current), db=Depends(database)):
    issuer(db, u)
    rid = sql(
        db,
        """select details->>'asset' from mobile_reports where id=:ref and kind='IT Support'
           and details->>'direct'='true' for update""",
        ref=data.id,
    ).scalar()
    check(rid and data.action != "Assign")
    rec = db.get(Record, int(rid), with_for_update=True)
    check(rec and rec.kind == KIND)
    operations.require(db, u, rec, "Edit", "Notes")
    return mobile.ticket_event(db, u, data, True, asset_agent=True)


def can_purge(db, u):
    return bool(
        db.info.get("tenant")
        and u.role == "MD"
        and policy(db).purge
        and all(access.allowed(db, u, KIND, x) for x in ("View", "Delete", "Restore"))
    )


class Purge(Strict):
    tag: str = Field(min_length=1, max_length=100)
    reason: str = Field(min_length=8, max_length=500)
    version: int


@app.post("/api/v1/assets/{rid}/purge")
def purge(rid: int, data: Purge, u=Depends(current), db=Depends(database)):
    check(can_purge(db, u))
    saas.lock(db, db.info["tenant"])
    row = db.get(Record, rid, with_for_update=True)
    check(row and row.kind == KIND)
    owner = db.get(Employee, row.owner)
    check(
        all(
            access.allowed(db, u, KIND, a, owner) for a in ("View", "Delete", "Restore")
        )
    )
    archived = db.get(access.Archived, rid)
    check(
        archived and row.version == data.version,
        "Archive the device first or refresh the list.",
        409,
    )
    check(
        datetime.fromisoformat(archived.at).replace(tzinfo=timezone.utc)
        <= datetime.now(timezone.utc) - timedelta(days=policy(db).retention),
        "Retention period has not elapsed.",
        409,
    )
    d = sql(
        db, "select asset,asset_profile,asset_history from records where id=:r", r=rid
    ).one()
    check(
        d.asset and d.asset.get("mode") == "Device" and data.tag == d.asset.get("tag"),
        "Type the exact device tag.",
        422,
    )
    profile = d.asset_profile or {}
    check(
        row.stage in ("In stock", "Retired")
        and not d.asset.get("custodian")
        and not profile.get("files")
        and not profile.get("facts", {}).get("employeeId")
        and not any(e.get("action") != "Registered" for e in d.asset_history or []),
        "Custody, documents or history require retention.",
        409,
    )
    linked = sql(
        db,
        """select 1 where exists(select 1 from asset_components where asset_id=:r)
          or exists(select 1 from mobile_reports where details->>'asset'=:id)
          or exists(select 1 from asset_store where data->>'rid'=:id or data->>'peer'=:id
                or (key like 'job/%' and data->'ids' @> to_jsonb(cast(:r as int)))
                or key like 'hardware/%/'||:id||'/%' or key='hardware/fields/'||:id)
          or exists(select 1 from reviews where record=:r)
          or exists(select 1 from record_sources where child=:r or source=:r)
          or exists(select 1 from operations where record=:r)
          or exists(select 1 from record_contributors where record=:r and actor<>:owner)""",
        r=rid,
        id=str(rid),
        owner=row.owner,
    ).first()
    check(not linked, "Linked records require retention.", 409)
    # Keep the original registration evidence and the deletion reason in the audit trail.
    hw.store(
        db,
        u,
        "retention/" + str(rid),
        dict(
            tag=data.tag,
            at=archived.at,
            actor=archived.actor,
            reason=data.reason,
            history=d.asset_history,
        ),
    )
    log(db, u, f"Permanent removal #{rid} {data.tag} · {data.reason}")
    try:
        sql(db, "delete from record_contributors where record=:r", r=rid)
        db.delete(archived)
        db.flush()
        db.delete(row)
        db.commit()
    except IntegrityError:
        db.rollback()
        check(False, "Linked records require retention.", 409)
    return {"ok": True}


class DraftVersion(Strict):
    base: int
    revision: int


class FormDraft(DraftVersion):
    field: hw.Definition


def checked_draft(db, u, data, discard=False):
    hw.guard(db, u, "Edit")
    saas.lock(db, db.info["tenant"])
    key = f"forms/draft/{u.id}"
    prior = hw.read(db, key) or {}
    check(
        data.revision == prior.get("revision", 0)
        and data.base == prior.get("base", data.base)
        and (discard or data.base == hw.schema(db)["version"]),
        "Form changed. Reload and compare before saving.",
        409,
    )
    return key, hw.draft_fields(prior)


@app.put("/api/v1/assets/hardware/form-draft")
def save_draft(data: FormDraft, u=Depends(current), db=Depends(database)):
    key, fields = checked_draft(db, u, data)
    field = data.field.model_dump()
    check(
        field["label"].strip()
        and not hw.credential_field(field["key"], field["label"]),
        "Use a descriptive field name. Do not store credentials.",
        422,
    )
    pending = {hw.field_identity(f): f for f in fields}
    pending[hw.field_identity(field)] = field
    draft = dict(
        base=data.base, revision=data.revision + 1, fields=list(pending.values())
    )
    check(
        len(pending) <= 100 and len(json.dumps(draft)) < 1500000,
        "Draft too large.",
        422,
    )
    hw.store(db, u, key, draft)
    ap.enforce_storage(db)
    log(db, u, f"Saved asset form draft v{draft['revision']}")
    db.commit()
    return draft


@app.post("/api/v1/assets/hardware/form-draft/publish")
def publish_draft(data: DraftVersion, u=Depends(current), db=Depends(database)):
    key, fields = checked_draft(db, u, data)
    check(fields, "Draft unavailable.", 409)
    schema = hw.schema(db)
    merged = {hw.field_identity(f): f for f in schema["fields"]}
    merged.update((hw.field_identity(f), f) for f in fields)
    config = hw.Schema.model_validate(dict(schema, fields=list(merged.values())))
    # The shared schema writer validates the whole set before committing once.
    return hw.configure(config, u, db)


@app.delete("/api/v1/assets/hardware/form-draft")
def discard_draft(data: DraftVersion, u=Depends(current), db=Depends(database)):
    key, fields = checked_draft(db, u, data, discard=True)
    check(fields, "Draft unavailable.", 409)
    sql(db, "delete from asset_store where key=:k", k=key)
    log(db, u, "Discarded unpublished asset form draft")
    db.commit()
    return {"ok": True}


class Return(Strict):
    version: int
    condition: str = Field(min_length=2, max_length=150)


@app.post("/api/v1/assets/{rid}/return")
def receive(rid: int, data: Return, u=Depends(current), db=Depends(database)):
    issuer(db, u)
    saas.lock(db, db.info["tenant"])
    rec = db.get(Record, rid, with_for_update=True)
    check(rec and rec.kind == KIND)
    operations.require(db, u, rec, "Assign", "Edit", "Notes")
    operations.protected(db, rid)
    enterprise.guard_edit(db, rec)
    check(
        not db.query(enterprise.Policy).filter_by(kind=KIND, enabled=True).first(),
        "Use the governed workflow.",
        409,
    )
    check(
        rec.stage == "Assigned" and rec.version == data.version,
        "Assignment changed. Refresh first.",
        409,
    )
    a, p = sql(db, "select asset,asset_profile from records where id=:i", i=rid).one()
    check(a and a.get("mode") == "Device")
    check(
        not sql(
            db,
            """select 1 from mobile_reports where details->>'asset'=:r and
        ((kind='Request New Asset' and status='Issued') or (details->>'direct'='true' and coalesce(details->>'state','') not in ('Resolved','Closed')))""",
            r=str(rid),
        ).first(),
        "Finish the handover or open repair before return.",
        409,
    )
    p = p or {}
    facts = p.setdefault("facts", {})
    former = facts.pop("employeeId", None)
    facts.pop("assignedDate", None)
    ap.event(
        db,
        u,
        rid,
        "Transfer",
        f"Returned from {a.get('custodian','')} · {data.condition}",
    )
    a.update(custodian="", condition=data.condition)
    sql(
        db,
        "update records set asset=cast(:a as jsonb),asset_profile=cast(:p as jsonb) where id=:r",
        a=json.dumps(a),
        p=json.dumps(p),
        r=rid,
    )
    if former:
        sql(
            db,
            """update mobile_reports set status='Returned',details=details||cast(:v as jsonb)
            where details->>'asset'=:r and employee=:e and status='Acknowledged' and kind='Request New Asset'""",
            v=json.dumps(dict(returned=now(), returnCondition=data.condition)),
            r=str(rid),
            e=int(former),
        )
    rec.version += 1
    rec.stage = "In stock"
    enterprise.track(db, rid, u.id)
    log(db, u, f"Returned device #{rid}")
    db.commit()
    return {"ok": True}
