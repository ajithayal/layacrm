"""Tenant-local QR policy, assignment snapshots and authenticated resolution."""

import uuid
from fastapi import Depends, HTTPException, BackgroundTasks, Request
from .asset_profiles import (
    Identify,
    AssignQR,
    Lookup,
    Settings,
    event,
    enforce_storage,
    KIND,
)
from .tenancy import sql, check


def register(app, current, database, auth, device, stored, put, admin):
    from . import access, mobile, enterprise, asset_flow, saas
    from .main import log

    def audit(db, u, action, rid=None, revision=0, method="", result="OK"):
        put(
            db,
            u,
            "qr/event/" + uuid.uuid4().hex,
            dict(
                action=action,
                record=rid,
                revision=revision,
                method=method,
                result=result,
            ),
        )

    @app.get("/api/v1/assets/qr/events")
    def events(u=Depends(current), db=Depends(database)):
        auth(db, u)
        check(admin(u))
        return [
            dict(**row.data, actor=row.actor, at=row.changed)
            for row in sql(
                db,
                """select actor,data,changed from asset_store where key like 'qr/event/%'
            order by changed desc limit 500""",
            )
        ]

    @app.post("/api/v1/assets/qr/assign")
    def assign(data: AssignQR, u=Depends(current), db=Depends(database)):
        auth(db, u, "Edit")
        check(admin(u))
        saas.lock(db, db.info["tenant"])
        asset_flow.change(db, u, "labels")
        settings = Settings.model_validate(stored(db, "settings") or {})
        check(settings.version == data.version, "Refresh template settings.", 409)
        design = settings.templates.get(data.template)
        if data.action == "Assign":
            check(design and not design.archived, "Choose an active template.", 422)
        for key, version in sorted(data.records.items()):
            check(
                key.isdigit() and len(key) < 12 and key == str(int(key)),
                "Invalid selection.",
                422,
            )
            rid = int(key)
            r, _ = device(db, u, rid, "Edit")
            enterprise.guard_edit(db, r)
            check(r.version == version, "Asset changed. Refresh before retrying.", 409)
            check(
                sql(
                    db,
                    "select asset_key from records where id=:r and asset->>'mode'='Device'",
                    r=rid,
                ).scalar(),
                "Register device first.",
                409,
            )
            if data.action == "Assign":
                sql(
                    db,
                    """update records set asset_profile=jsonb_set(coalesce(asset_profile,'{}'::jsonb),
                    '{label}',cast(:v as jsonb)) where id=:r""",
                    r=rid,
                    v=design.model_dump_json(),
                )
            else:
                put(
                    db,
                    u,
                    "qr/token/" + key,
                    dict(token=uuid.uuid4().hex if data.action == "Rotate" else ""),
                )
            r.version += 1
            audit(db, u, data.action, rid, design.revision if design else 0)
            event(db, u, rid, "QR " + data.action, data.template if design else "")
            log(db, u, f"QR {data.action} #{rid}")
        enforce_storage(db)
        db.commit()
        return {"count": len(data.records)}

    @app.post("/api/v1/me/asset-scan")
    def scan(data: Lookup, u=Depends(current), db=Depends(database)):
        check(
            db.info.get("tenant")
            and KIND in db.info["enabled"]
            and "View" not in db.info["license"]["restrictions"]
        )
        # No raw scanner inputs or tokens in audit records.
        try:
            raw = data.value.splitlines()[0].removeprefix("Asset ID: ").strip()
            by_token = "#scan/" in raw or "#asset/" in raw
            value = raw.split("#")[-1].split("/")[-1] if by_token else raw
            check(value and len(value) <= 160, "Asset unavailable.", 404)
            matches = sql(
                db,
                """select r.id,r.asset,r.asset_key,r.asset_profile,r.title,r.stage,r.asset_history
                from records r left join asset_store s on s.key='qr/token/'||r.id
                where r.kind='IT assets' and r.asset->>'mode'='Device'
                and not exists(select 1 from archived_records a where a.record=r.id)
                and case when :token then coalesce(s.data->>'token',r.asset_key::text)=:v
                    else lower(r.asset->>'tag')=lower(:v) end limit 2""",
                token=by_token,
                v=value,
            ).all()
            check(len(matches) == 1, "Asset unavailable.", 404)
            row = matches[0]
            meta = row.asset_profile or {}
            f = meta.get("facts", {})
            label = meta.get("label") or {}
            settings = stored(db, "settings") or {}
            fields = label.get("scanFields")
            if fields is None:
                fields = settings.get("scanFields")
            if fields is None:
                fields = settings.get("qrFields", ["type", "make", "model", "serial"])
            full = False
            if access.allowed(db, u, KIND, "View"):
                record, owner = device(db, u, row.id)
                full = True
            else:
                check(
                    mobile.personal_access(db, u)
                    and any(a["id"] == row.id for a in mobile.personal_assets(u, db))
                )
            a = row.asset
            values = {
                k: a.get(k)
                for k in (
                    "tag",
                    "type",
                    "make",
                    "model",
                    "serial",
                    "condition",
                    "location",
                    "floor",
                )
            }
            values.update(
                title=row.title,
                stage=row.stage,
                warrantyEnd=f.get("warrantyEnd"),
                org=db.info["company"]["profile"].get("display"),
            )
            if full:
                values.update(
                    department=a.get("department"),
                    siteBranch=f.get("siteBranch"),
                    warrantyStart=f.get("warrantyStart"),
                )
                if admin(u) and access.allowed(db, u, KIND, "Value", owner):
                    values.update(
                        price=str(record.amount),
                        **{k: f.get(k) for k in ("vendor", "invoice", "purchaseDate")},
                    )
                if admin(u) and access.allowed(db, u, KIND, "Notes", owner):
                    history = row.asset_history or []
                    values.update(
                        custodian=a.get("custodian"),
                        employeeId=f.get("employeeId"),
                        amc=" ".join(
                            filter(
                                None,
                                [f.get(k) for k in ("provider", "amcStart", "amcEnd")],
                            )
                        ),
                        accessories=" / ".join(
                            filter(None, [a.get("mouse"), a.get("bag")])
                        ),
                        software=a.get("os"),
                        updated=history[-1].get("at") if history else None,
                        custom=" · ".join(
                            k[7:] + " = " + str(v)
                            for k, v in f.items()
                            if k.startswith("custom:")
                            and k[7:]
                            in settings.get("fields", {}).get(a.get("type"), [])
                        ),
                    )
                    for key, actions in {
                        "issues": ["Assignment", "Issue", "Transfer"],
                        "returns": ["Return"],
                        "repairs": ["Repair", "Maintenance"],
                    }.items():
                        values[key] = " · ".join(
                            str(e.get("at")) + " " + e["action"]
                            for e in history
                            if e.get("action") in actions
                        )
                    if "licenses" in fields and access.allowed(
                        db, u, KIND, "Value", owner
                    ):
                        linked = []
                        for ref in sql(
                            db,
                            """select r.id, r.asset->>'type' as product
                            from records r join record_sources s on
                            (s.child=r.id and s.source=:rid) or (s.source=r.id and s.child=:rid)
                            where r.kind='IT assets' and r.asset->>'mode'='License'
                            and not exists(select 1 from archived_records ar where ar.record=r.id)""",
                            rid=row.id,
                        ):
                            try:
                                _, license_owner = device(db, u, ref.id)
                            except HTTPException:
                                continue
                            if (
                                access.allowed(db, u, KIND, "Value", license_owner)
                                and ref.product
                            ):
                                linked.append(ref.product)
                        values["licenses"] = " · ".join(linked)
                    if "tickets" in fields:
                        values["tickets"] = " · ".join(
                            f"#{t.id} {t.status}"
                            for t in sql(
                                db,
                                """select id,details->>'state' as status from mobile_reports where kind='IT Support'
                            and details->>'direct'='true' and details->>'asset'=:r and employee<>:u""",
                                r=str(row.id),
                                u=u.id,
                            )
                        )
            audit(db, u, "Scan", row.id, label.get("revision", 0), data.method)
            result = dict(
                id=row.id,
                key=str(row.asset_key) if full and row.asset_key else None,
                fields={k: values[k] for k in ["tag", *fields] if values.get(k)},
            )
            db.commit()
            return result
        except HTTPException:
            audit(db, u, "Scan", method=data.method, result="Unavailable")
            db.commit()
            raise HTTPException(404, "Asset unavailable.")


def generation_jobs(app, current, database, auth, device, stored, put, identify):
    """Chunked, idempotent registration with a durable progress journal.

    Each chunk rechecks the original session and current permissions. No
    authentication material is persisted. Re-preview resumes interrupted work.
    """
    from .main import Session, engine
    from . import tenancy

    def work(request, tenant, actor, key, data):
        for offset in range(0, len(data.ids), 20):
            with Session(engine, expire_on_commit=False) as db:
                try:
                    tenancy.route(db, request)
                    check(db.info.get("tenant") == tenant)
                    user = current(request, db)
                    check(user.id == actor)
                    auth(db, user, "Edit")
                    entry = stored(db, key, True)
                    check(entry and entry["done"] == offset)
                    chunk = data.ids[offset : offset + 20]
                    entry["done"] += len(chunk)
                    entry["status"] = (
                        "Complete" if entry["done"] == entry["total"] else "Running"
                    )
                    put(db, user, key, entry)
                    # Commit the labels and progress in the same transaction.
                    identify(data.model_copy(update={"ids": chunk}), user, db)
                except Exception:
                    db.rollback()
                    tenancy.enter(db, tenant)
                    sql(
                        db,
                        """update asset_store set data=data||'{"status":"Failed"}'::jsonb,
                        changed=now() where key=:k and actor=:actor and data->>'status'!='Complete'""",
                        k=key,
                        actor=actor,
                    )
                    db.commit()
                    return

    @app.post("/api/v1/assets/qr/generate")
    def enqueue(
        data: Identify,
        request: Request,
        tasks: BackgroundTasks,
        u=Depends(current),
        db=Depends(database),
    ):
        auth(db, u, "Edit")
        check(
            data.confirm and len(set(data.ids)) == len(data.ids),
            "Confirm the reviewed devices.",
            422,
        )
        for rid in sorted(data.ids):
            r, _ = device(db, u, rid, "Edit")
            check(
                data.versions.get(str(rid)) == r.version,
                "Preview changed. Review again.",
                409,
            )
        code = uuid.uuid4()
        key = "qr/generate/" + str(code)
        entry = dict(id=str(code), status="Queued", total=len(data.ids), done=0)
        put(db, u, key, entry)
        enforce_storage(db)
        tasks.add_task(work, request, db.info["tenant"], u.id, key, data)
        db.commit()
        return entry

    @app.get("/api/v1/assets/qr/generate/{code}")
    def progress(code: uuid.UUID, u=Depends(current), db=Depends(database)):
        auth(db, u, "Edit")
        entry = sql(
            db,
            "select data from asset_store where key=:k and actor=:a",
            k="qr/generate/" + str(code),
            a=u.id,
        ).scalar()
        check(entry, "Job unavailable.", 404)
        return entry
