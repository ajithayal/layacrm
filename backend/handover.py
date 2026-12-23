"""Issue approved employee requests from serialized stock in the existing tenant."""

import json
from uuid import UUID
from typing import Literal

from fastapi import Depends
from pydantic import Field

from . import access, asset_profiles, enterprise, mobile, operations
from .main import Employee, Record, app, current, database, log, now
from .tenancy import Strict, check, sql


class Issue(Strict):
    device: int
    version: int = Field(ge=1)
    condition: str = Field(min_length=1, max_length=160)


def require_issuer(db, user):
    check(db.info.get("tenant") and mobile.allowed(db))
    rights = access.effective(db, user)
    check(
        user.role in ("MD", asset_profiles.ADMIN)
        and all(
            access.permits(rights, user, "IT assets", a)
            for a in ("View", "Edit", "Assign")
        )
    )
    return rights


@app.get("/api/v1/assets/handover/queue")
def queue(user=Depends(current), db=Depends(database)):
    require_issuer(db, user)
    return [
        dict(r)
        for r in sql(
            db,
            """
        select r.id,r.summary,r.at,e.name,e.branch,r.status,r.details->>'tag' as tag,r.details->>'category' as category,requester.name as requester,r.details->'reserved' as reserved
        from mobile_reports r join employees e on r.employee=e.id left join employees requester on requester.id::text=r.details->>'requester'
        where r.kind='Request New Asset' and r.status in ('Approved','Issued','Acknowledged')
        and r.reviewer<>r.employee and r.employee<>:actor order by r.at desc
    """,
            actor=user.id,
        ).mappings()
    ]


class Hold(Strict):
    device: int
    version: int
    release: bool = False


def reservation(db, rid):
    return (
        sql(
            db,
            """select data from asset_store where key like :k
          order by (data->>'version')::int desc limit 1""",
            k=f"work/{rid}/reservation/%",
        ).scalar()
        or {}
    )


def record_hold(db, u, rid, ref, state, prev):
    from .hardware import store

    key = str(__import__("uuid").uuid4())
    store(
        db,
        u,
        f"work/{rid}/reservation/{key}",
        dict(
            id=key,
            rid=rid,
            kind="reservation",
            state=state,
            version=prev.get("version", 0) + 1,
            request=str(ref),
            description="Handover " + str(ref),
        ),
    )
    asset_profiles.event(
        db, u, rid, "Asset operation", "Reservation " + state + " " + str(ref)
    )
    log(db, u, f"{state} device #{rid} for {ref}")


@app.post("/api/v1/assets/handover/{reference}/reserve")
def reserve(reference: UUID, data: Hold, user=Depends(current), db=Depends(database)):
    from . import saas

    rights = require_issuer(db, user)
    saas.lock(db, db.info["tenant"])
    req = sql(
        db,
        """select details,employee from mobile_reports where kind='Request New Asset'
       and status='Approved' and id=:r and reviewer<>employee and employee<>:u for update""",
        r=reference,
        u=user.id,
    ).first()
    check(
        req
        and access.permits(
            rights, user, "IT assets", "Assign", db.get(Employee, req.employee)
        )
    )
    rec = db.get(Record, data.device, with_for_update=True)
    check(rec and rec.kind == "IT assets")
    operations.require(db, user, rec, "Assign", "Edit")
    enterprise.guard_edit(db, rec)
    device = sql(db, "select asset from records where id=:i", i=rec.id).scalar()
    prior = reservation(db, rec.id)
    check(
        rec.stage == "In stock"
        and rec.version == data.version
        and device
        and device.get("mode") == "Device"
        and (
            not req.details.get("category")
            or req.details["category"] == device.get("type")
        ),
        "Select matching available stock.",
        409,
    )
    if data.release:
        check(
            req.details.get("reserved") == rec.id
            and prior.get("request") == str(reference)
            and prior.get("state") == "Reserved",
            "Reservation changed.",
            409,
        )
    else:
        check(
            not req.details.get("reserved") and prior.get("state") != "Reserved",
            "Already reserved.",
            409,
        )
    record_hold(
        db, user, rec.id, reference, "Released" if data.release else "Reserved", prior
    )
    sql(
        db,
        "update mobile_reports set details=details||cast(:d as jsonb) where id=:r",
        r=reference,
        d=json.dumps(dict(reserved=None if data.release else rec.id)),
    )
    rec.version += 1
    db.commit()
    return {"ok": True}


@app.post("/api/v1/assets/handover/{reference}")
def issue(reference: UUID, data: Issue, user=Depends(current), db=Depends(database)):
    from . import saas

    rights = require_issuer(db, user)
    saas.lock(db, db.info["tenant"])
    request = sql(
        db,
        """select employee,status,reviewer,details from mobile_reports where id=:ref
        and kind='Request New Asset' for update""",
        ref=reference,
    ).first()
    check(
        request
        and request.reviewer
        and request.employee not in (user.id, request.reviewer)
    )
    check(request.status == "Approved", "Request is no longer awaiting issue.", 409)
    recipient = db.get(Employee, request.employee)
    check(
        recipient
        and enterprise.active(db, recipient.id)
        and mobile.personal_access(db, recipient)
        and access.permits(rights, user, "IT assets", "Assign", recipient)
    )
    mobile.grant(db, recipient)
    record = db.get(Record, data.device, with_for_update=True)
    check(record and record.kind == "IT assets")
    operations.require(db, user, record, "Edit", "Assign")
    prior = reservation(db, record.id)
    hold = request.details.get("reserved")
    if hold:
        check(
            hold == record.id
            and prior.get("request") == str(reference)
            and prior.get("state") == "Reserved",
            "Choose the reserved device.",
            409,
        )
        record_hold(db, user, record.id, reference, "Released", prior)
    else:
        check(
            prior.get("state") != "Reserved",
            "Device reserved for a different request.",
            409,
        )
    enterprise.guard_edit(db, record)
    check(
        not db.query(enterprise.Policy)
        .filter_by(kind="IT assets", enabled=True)
        .first(),
        "A separate asset policy is active. Complete the governed workflow before issue.",
        409,
    )
    operations.protected(db, record.id)
    check(
        record.version == data.version and record.stage == "In stock",
        "Refresh stock before issuing.",
        409,
    )
    info = sql(
        db, "select asset,asset_profile from records where id=:id", id=record.id
    ).one()
    device = info.asset or {}
    check(
        device.get("mode") == "Device" and device.get("tag") and data.condition.strip(),
        "Choose a serialized device and record its condition.",
        422,
    )
    if request.details.get("category"):
        check(
            device.get("type") == request.details["category"],
            "Choose the requested device category.",
            422,
        )
    profile = info.asset_profile or {}
    timestamp = now()
    profile.setdefault("facts", {}).update(
        employeeId=str(recipient.id),
        assignedDate=timestamp[:10],
        siteBranch=recipient.branch,
    )
    device.update(
        custodian=recipient.name,
        department=recipient.department,
        condition=data.condition.strip(),
    )
    record.stage = "Assigned"
    record.version += 1
    db.flush()
    sql(
        db,
        """update records set asset=cast(:asset as jsonb),asset_profile=cast(:profile as jsonb)
              where id=:id""",
        asset=json.dumps(device),
        profile=json.dumps(profile),
        id=record.id,
    )
    detail = dict(
        reserved=None,
        asset=record.id,
        tag=device["tag"],
        issued=timestamp,
        issuer=user.id,
        condition=device["condition"],
        revision=record.version,
    )
    sql(
        db,
        """update mobile_reports set status='Issued',details=details || cast(:details as jsonb)
              where id=:ref""",
        ref=reference,
        details=json.dumps(detail),
    )
    asset_profiles.event(
        db,
        user,
        record.id,
        "Issued",
        f"{reference} to EMP{recipient.id} · {data.condition}",
    )
    enterprise.track(db, record.id, user.id)
    from .asset_flow import enqueue

    enqueue(db, user, recipient.id, reference, system=True)
    log(db, user, f"Issued asset #{record.id} against {reference}")
    db.commit()
    return {"ok": True}


@app.post("/api/v1/mobile/receipt/{reference}")
def accept(reference: UUID, user=Depends(current), db=Depends(database)):
    request = sql(
        db,
        """select details,status from mobile_reports where id=:ref and employee=:employee
        and kind='Request New Asset' for update""",
        ref=reference,
        employee=user.id,
    ).first()
    check(request)
    check(request.status == "Issued", "This issue is no longer pending.", 409)
    mobile.grant(db, user)
    rid = request.details["asset"]
    record = db.get(Record, rid, with_for_update=True)
    check(
        record
        and record.version == request.details["revision"]
        and any(a["id"] == rid for a in mobile.personal_assets(user, db)),
        "The assignment changed. Ask IT to verify the handover.",
        409,
    )
    sql(
        db,
        """update mobile_reports set status='Acknowledged',
              details=details || jsonb_build_object('accepted',now()) where id=:ref""",
        ref=reference,
    )
    asset_profiles.event(db, user, rid, "Acknowledged", str(reference))
    log(db, user, f"Acknowledged asset #{rid} against {reference}")
    db.commit()
    return {"ok": True}


def approvers(db, requester):
    membership = db.get(enterprise.Membership, requester.id)
    manager = membership.manager if membership else None
    candidates = db.query(Employee).filter(Employee.id != requester.id)
    if manager:
        candidates = candidates.filter(Employee.id == manager)
    else:
        candidates = candidates.filter(Employee.branch == requester.branch)
    return [
        dict(id=p.id, name=p.name, mapped=bool(manager))
        for p in candidates
        if enterprise.valid_reviewer(db, p.id)
        and access.allowed(db, p, "IT assets", "Approve", requester)
        and enterprise.review_allowed(db, p, "IT assets", requester)
    ]


@app.get("/api/v1/mobile/assets/approvers")
def options(user=Depends(current), db=Depends(database)):
    mobile.grant(db, user)
    return approvers(db, user)


class AssetDecision(Strict):
    result: Literal["Approved", "Rejected"]
    reason: str = Field(min_length=1, max_length=500)


@app.get("/api/v1/assets/requests/pending")
def pending(user=Depends(current), db=Depends(database)):
    check(mobile.allowed(db) and access.allowed(db, user, "IT assets", "Approve"))
    rows = sql(
        db,
        """select r.id,r.at,r.employee,e.name,r.summary from mobile_reports r
             join employees e on e.id=r.employee where r.status='Pending'
             and r.kind='Request New Asset' and not (r.details ? 'requester') and r.details->>'approver'=:uid order by r.at""",
        uid=str(user.id),
    )
    return [
        dict(r)
        for r in rows.mappings()
        if any(a["id"] == user.id for a in approvers(db, db.get(Employee, r.employee)))
    ]


@app.get("/api/v1/assets/requests/history")
def decisions(user=Depends(current), db=Depends(database)):
    check(mobile.allowed(db) and access.allowed(db, user, "IT assets", "Approve"))
    rows = sql(
        db,
        """select r.id,r.at,r.employee,e.name,r.summary,r.status
             from mobile_reports r join employees e on e.id=r.employee
             where r.status in ('Approved','Issued','Acknowledged','Rejected')
             and r.kind='Request New Asset' and r.reviewer=:actor
             and r.employee<>:actor order by r.at desc""",
        actor=user.id,
    )
    return [
        dict(r)
        for r in rows.mappings()
        if access.allowed(
            db, user, "IT assets", "Approve", db.get(Employee, r.employee)
        )
    ]


@app.post("/api/v1/assets/requests/{reference}/decision")
def decide(
    reference: UUID, data: AssetDecision, user=Depends(current), db=Depends(database)
):
    check(mobile.allowed(db) and bool(data.reason.strip()))
    request = sql(
        db,
        """select employee from mobile_reports where id=:id and kind='Request New Asset'
                and not (details ? 'requester') and details->>'approver'=:uid for update""",
        id=reference,
        uid=str(user.id),
    ).first()
    check(
        request
        and any(
            a["id"] == user.id
            for a in approvers(db, db.get(Employee, request.employee))
        )
    )
    return mobile.record_decision(
        mobile.Decision(kind="reports", id=reference, result=data.result),
        user,
        db,
        data.reason.strip(),
    )
