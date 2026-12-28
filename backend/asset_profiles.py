"""Scoped device profiles, permanent identifiers, attachments and label jobs."""

import base64, json, os, re, uuid
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Literal
from fastapi import Depends, Request, HTTPException
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from pydantic import BaseModel, Field, ConfigDict, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )


ScanField = Literal["title","type","make","model","serial","stage","custodian","employeeId",
    "department","siteBranch","location","purchaseDate","price","warrantyStart","warrantyEnd",
    "vendor","invoice","amc","repairs","issues","returns","accessories","software","licenses","tickets",
    "updated","custom","condition","org","floor"]


class Lookup(Strict):
    value: str = Field(min_length=1, max_length=2048)
    method: Literal["Camera","Keyboard / USB","Link","Image"]


class AssignQR(Strict):
    action: Literal["Assign","Rotate","Revoke"]
    template: str = Field("",max_length=80)
    version: int
    records: dict[str,int] = Field(min_length=1,max_length=250)


class Label(Strict):
    scanFields: list[ScanField] | None = Field(None,max_length=30)
    description: str = Field("",max_length=240)
    category: str = Field("",max_length=100)
    custom: str = Field("",max_length=80)
    align: Literal["start","middle","end"]="start"
    italic: bool=False
    revision: int=0
    archived: bool=False
    createdBy: int=0
    createdAt: str=""
    updatedAt: str=""
    uid: str = Field("",max_length=40)
    design: str = Field(max_length=80)
    width: float = Field(ge=12, le=200)
    height: float = Field(ge=12, le=280)
    qr: float = Field(ge=10, le=200)
    ink: str = Field(pattern="^#[0-9A-Fa-f]{6}$")
    bg: str = Field(pattern="^#[0-9A-Fa-f]{6}$")
    font: Literal["Arial", "Georgia", "monospace"]
    size: float = Field(ge=1, le=12)
    border: Literal["none", "solid", "dashed", "double"]
    logoWidth: float = Field(0,ge=0,le=200)
    logoHeight: float = Field(0,ge=0,le=200)
    logoFit: Literal["meet","slice"]="meet"
    centerLogo: bool = False
    locked: list[str]=Field(default_factory=list,max_length=24)
    logo: str = Field("", max_length=180000)
    visible: list[
        Literal["tag", "org", "serial", "category", "support", "barcode", "logo","title","model","custodian","department","siteBranch","location","purchaseDate","warrantyEnd","custom","line","icon"]
    ] = Field(max_length=22)
    positions: dict[str, tuple[float, float]] = Field(max_length=24)

    @model_validator(mode="after")
    def valid(self):
        if self.logo and not re.fullmatch(
            r"data:image/(?:png|jpeg);base64,[a-zA-Z0-9+/=]+", self.logo
        ):
            raise ValueError("Logo")
        if "qr" not in self.positions or len(set(self.visible))!=len(self.visible):
            raise ValueError("Check QR placement and duplicate components")
        x, y = self.positions["qr"]
        if (
            min(x, y) < 0
            or x + self.qr > self.width + 0.01
            or y + self.qr > self.height + 0.01
        ):
            raise ValueError("QR placement")
        return self


class Upload(Strict):
    name: str = Field(min_length=1, max_length=150)
    kind: Literal[
        "Asset photograph",
        "Purchase invoice",
        "Purchase order",
        "Warranty certificate",
        "AMC document",
        "Other",
    ]
    data: str = Field(max_length=4200000)

    @model_validator(mode="after")
    def valid(self):
        prefix, _, encoded = self.data.partition(",")
        types = {
            "data:image/png;base64": b"\x89PNG\r\n\x1a\n",
            "data:image/jpeg;base64": b"\xff\xd8\xff",
            "data:application/pdf;base64": b"%PDF-",
        }
        if prefix not in types or (
            self.kind == "Asset photograph" and "image/" not in prefix
        ):
            raise ValueError("Document type")
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > 3000000 or not raw.startswith(types[prefix]):
            raise ValueError("Invalid document")
        return self


class InventoryLayout(Strict):
    columns: list[str] = Field(max_length=512)


class Profile(Strict):
    key: uuid.UUID
    facts: dict[str, str] = Field(default_factory=dict, max_length=110)
    files: list[Upload] = Field(default_factory=list, max_length=12)
    label: Label
    printer: str = Field("Browser", max_length=150)
    copies: int = Field(1, ge=1, le=50)
    auto: bool = False
    operation: Literal["Create", "Edit", "Assign", "Transfer"] = "Edit"

    @model_validator(mode="after")
    def validate_limits(self):
        if sum(len(f.data) for f in self.files) > 14000000:
            raise ValueError("Attachment limit")
        reserved = set(
            "group type tag serial quantity condition issue custodian location floor department division area make model mouse os cpu hdd ssd ram bag lan wlan login userAccount adminAccount ip physicalIp remarks comments owner stage source bucket title due notes org live stock faulty mode".split()
        )
        if reserved.intersection(self.facts):
            raise ValueError("Use the dedicated device fields for inventory data.")
        for k, v in self.facts.items():
            if (
                not k
                or len(k) > 90
                or len(v) > 2000
                or "\x00" in v
                or re.search("password|secret|token", k, re.I)
            ):
                raise ValueError("Invalid detail")
        return self


def migrate(engine):
    with engine.begin() as conn:
        run = conn.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        if run("select 1 from laya_control.migrations where version=7").scalar():
            return
        run(
            """alter table laya_shared.records add column asset_key uuid, add column asset_profile jsonb,
            add column asset_history jsonb"""
        )
        run(
            "create unique index asset_keys on laya_shared.records(asset_key) where asset_key is not null"
        )
        run("alter table laya_shared.employees add column login_alias text")
        run(
            "create unique index employee_alias on laya_shared.employees(tenant_id,lower(login_alias)) where login_alias is not null"
        )
        run(
            """create table laya_shared.asset_store(
         tenant_id uuid not null default nullif(current_setting('laya.tenant',true),'')::uuid references laya_control.tenants(id),
         key text not null, actor integer not null, data jsonb not null, changed timestamptz not null default now(),
         primary key(tenant_id,key),foreign key(tenant_id,actor) references laya_shared.employees(tenant_id,id))"""
        )
        run("alter table laya_shared.asset_store enable row level security")
        run("alter table laya_shared.asset_store force row level security")
        expr = "tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid"
        run(
            f"create policy tenant_boundary on laya_shared.asset_store using ({expr}) with check ({expr})"
        )
        run(
            "grant select,insert,update,delete on laya_shared.asset_store to laya_workspace_v1"
        )
        run("insert into laya_control.migrations(version) values(7)")


FINANCE = {
    "vendor",
    "purchaseOrder",
    "invoice",
    "purchaseDate",
    "price",
    "gst",
    "total",
    "payment",
    "depreciation",
    "usefulLife",
    "residual",
}
PLACEMENT = {"building", "rack", "assignedDate", "manager", "siteBranch", "employeeId"}
SENSITIVE = {"internal", "mac", "gateway", "dns", "managementIP"}
KIND = "IT assets"
ADMIN = "Asset Manager"


def connect():
    from .main import app, current, database, Record, log, now, Employee
    from . import operations, access, enterprise, assets, saas
    from .tenancy import sql, check

    def auth(db, u, *actions):
        check(
            db.info.get("tenant")
            and all(access.allowed(db, u, KIND, x) for x in ["View", *actions])
        )

    def device(db, u, rid, *actions):
        auth(db, u)
        r = db.get(Record, rid, with_for_update=bool(actions))
        check(r and r.kind == KIND, "Asset unavailable.", 404)
        owner = operations.require(db, u, r, *actions)
        return r, owner

    def stored(db, k, lock=False):
        return sql(
            db,
            "select data from asset_store where key=:k"
            + (" for update" if lock else ""),
            k=k,
        ).scalar()

    def put(db, u, k, data):
        sql(
            db,
            """insert into asset_store(key,actor,data) values(:k,:u,cast(:v as jsonb))
         on conflict(tenant_id,key) do update set actor=excluded.actor,data=excluded.data,changed=now()""",
            k=k,
            u=u.id,
            v=json.dumps(data),
        )

    def admin(u):
        return u.role in ("MD", ADMIN)

    def printers(db):
        from .label_printer import allowed

        return allowed(db.info["tenant"])

    from . import asset_navigation, delivery, hardware

    @app.post("/api/v1/assets/{rid}/work")
    def save_work(rid: int, data: asset_navigation.Entry, u=Depends(current), db=Depends(database)):
        return asset_navigation.save(db, u, rid, data, device, put)

    @app.get("/api/v1/assets/{rid}/backups/{revision}")
    def read_backup(rid: int, revision: uuid.UUID, u=Depends(current), db=Depends(database)):
        check(admin(u))
        device(db, u, rid, "Edit", "Notes", "Export")
        entry = stored(db, f"work/{rid}/backup/{revision}")
        check(entry, "Snapshot not found.", 404)
        log(db, u, f"Downloaded asset configuration #{rid}")
        result = delivery.unseal(entry["sealed"])
        db.commit()
        return {"snapshot": result}

    @app.put("/api/v1/assets/inventory-columns")
    def save_columns(data: InventoryLayout, u=Depends(current), db=Depends(database)):
        from .asset_flow import enabled

        auth(db, u)
        enabled(db)
        check(not access.employee_role(u, access.effective(db, u)))
        keys = data.columns
        check(
            len(keys) == len(set(keys))
            and all(0 < len(k) <= 120 and k.isprintable() for k in keys),
            "Choose distinct inventory fields.",
            422,
        )
        # IDs only. A saved preference never authorizes an additional value.
        put(db, u, f"inventory/columns/{u.id}", {"keys": keys})
        db.commit()
        return {"ok": True}

    @app.get("/api/v1/assets/config")
    def config(u=Depends(current), db=Depends(database)):
        auth(db, u)
        can = admin(u) and access.allowed(db, u, KIND, "Edit")
        jobs = [
            dict(**r.data, at=r.changed)
            for r in sql(
                db,
                """select data,changed from asset_store
            where key like 'job/%' and (actor=:u or :a) order by changed desc limit 200""",
                u=u.id,
                a=can,
            )
        ]
        return dict(
            settings=stored(db, "settings") or {},
            admin=can,
            printers=printers(db),
            jobs=jobs,
            draft=bool(stored(db, f"draft/{u.id}")),
            base=os.getenv("CRM_ASSET_URL", "").rstrip("/"),
        )

    @app.put("/api/v1/assets/config")
    def configure(data: Settings, u=Depends(current), db=Depends(database)):
        auth(db, u, "Edit")
        check(admin(u))
        saas.lock(db, db.info["tenant"])
        last = stored(db, "settings")
        check(
            (last or {}).get("version", 0) == data.version,
            "Settings changed. Reload and try again.",
            409,
        )
        data.version += 1
        from .asset_flow import change
        prior = Settings.model_validate(last or {})
        from datetime import datetime, timezone
        stamp = datetime.now(timezone.utc).isoformat()
        check(prior.templates.keys() <= data.templates.keys(), "Archive saved designs instead of deleting them.",422)
        for name, label in data.templates.items():
            check(name and len(name)<=80 and name not in ("__proto__","prototype","constructor"),"Invalid template name.",422)
            old = prior.templates.get(name)
            if old == label and label.uid:
                continue
            label.design = name
            label.uid = (old and old.uid) or uuid.uuid4().hex
            label.createdBy = (old and old.createdBy) or u.id
            label.createdAt = (old and old.createdAt) or stamp
            label.revision = (old.revision if old else 0)+1
            label.updatedAt = stamp
        for key in data.defaults.values():
            check(key not in data.templates or not data.templates[key].archived,"Replace the category default before archiving.",422)
        if prior.fields != data.fields:
            change(db, u, "publish")
        label_options = data.model_dump(exclude={"fields", "version"})
        if prior.model_dump(exclude={"fields", "version"}) != label_options:
            change(db, u, "labels")
            put(db, u, "labels/version/" + str(data.version), data.model_dump())
        put(db, u, "settings", data.model_dump())
        enforce_storage(db)
        log(db, u, "Updated asset fields and sticker settings")
        db.commit()
        return data

    from .qr_studio import register
    register(app,current,database,auth,device,stored,put,admin)

    @app.get("/api/v1/assets/draft")
    def resume(u=Depends(current), db=Depends(database)):
        auth(db, u, "Create")
        saved = stored(db, f"draft/{u.id}")
        check(saved, "Draft unavailable.", 404)
        check(all(access.allowed(db, u, KIND, k) for k in saved["requires"]))
        return saved["draft"]

    @app.put("/api/v1/assets/draft")
    def draft(data: Draft, u=Depends(current), db=Depends(database)):
        auth(db, u, "Create")
        saas.lock(db, db.info["tenant"])
        put(
            db,
            u,
            f"draft/{u.id}",
            dict(
                draft=data.model_dump(mode="json"),
                requires=[
                    k for k in ("Notes", "Value") if access.allowed(db, u, KIND, k)
                ],
            ),
        )
        enforce_storage(db)
        db.commit()
        return {"ok": True}

    @app.delete("/api/v1/assets/draft")
    def discard(u=Depends(current), db=Depends(database)):
        auth(db, u, "Create")
        sql(db, "delete from asset_store where key=:k", k=f"draft/{u.id}")
        db.commit()
        return {"ok": True}

    @app.post("/api/v1/assets/identify")
    def identify(data: Identify, u=Depends(current), db=Depends(database)):
        auth(db, u, "Edit")
        preview = []
        for rid in sorted(set(data.ids)):
            r, _ = device(db, u, rid, "Edit")
            row = sql(
                db, "select asset,asset_key from records where id=:r", r=rid
            ).one()
            if row.asset_key:
                continue
            check(
                (row.asset or {}).get("mode", "Device") == "Device",
                "Only individual assets can receive QR links.",
                422,
            )
            tag = (row.asset or {}).get("tag") or "AST-" + uuid.uuid4().hex[:12].upper()
            preview.append(
                dict(
                    id=rid,
                    tag=tag,
                    category=(row.asset or {}).get("type", "Other Equipment"),
                    version=r.version,
                )
            )
            if data.confirm:
                check(
                    data.versions.get(str(rid)) == r.version,
                    "Preview has changed. Review it again.",
                    409,
                )
                enterprise.guard_edit(db, r)
                if not row.asset:
                    assets.persist(
                        db,
                        rid,
                        assets.Asset(
                            group=db.info["company"]["profile"]["display"],
                            type="Other Equipment",
                            tag=tag,
                        ),
                        r.stage,
                    )
                sql(
                    db,
                    "update records set asset_key=:k where id=:r",
                    r=rid,
                    k=uuid.uuid4(),
                )
                r.version += 1
                put(db,u,"qr/event/"+uuid.uuid4().hex,dict(action="Generate",record=rid,revision=0,method="Register",result="OK"))
                event(db, u, rid, "QR registered", tag)
                log(db, u, f"Registered QR for IT assets #{rid}")
        if data.confirm:
            db.commit()
        return preview

    from .qr_studio import generation_jobs
    generation_jobs(app,current,database,auth,device,stored,put,identify)

    @app.get("/api/v1/assets/{rid}")
    def detail(rid: int, u=Depends(current), db=Depends(database)):
        r, owner = device(db, u, rid)
        row = sql(
            db,
            "select asset_key,asset_profile,asset_history from records where id=:r",
            r=r.id,
        ).one()
        meta = row.asset_profile or {}
        facts = meta.get("facts", {})
        history = row.asset_history or []
        if not access.allowed(db, u, KIND, "Value", owner):
            facts = {k: v for k, v in facts.items() if k not in FINANCE}
            meta["files"] = [
                f for f in meta.get("files", []) if f["kind"] == "Asset photograph"
            ]
        if not access.allowed(db, u, KIND, "Notes", owner):
            facts = {
                k: v
                for k, v in facts.items()
                if k not in SENSITIVE and not k.startswith("custom:")
            }
            meta["files"] = [
                f for f in meta.get("files", []) if f["kind"] == "Asset photograph"
            ]
            history = [{**e, "note": ""} for e in history]
        # Restricted import metadata never enters the workspace feed or spreadsheet.
        sheet = None
        if admin(u) and access.allowed(db, u, KIND, "Notes", owner):
            source = stored(db, f"equipment/{rid}")
            if source:
                sheet = {k:source.get(k,"") for k in (
                    "previous", "userAccount", "adminAccount", "sourceSerial", "sourceHolder"
                )}
        return dict(
            hardware=hardware.detail(db,u,rid,
                sql(db,"select asset->>'type' from records where id=:r",r=rid).scalar())
                if admin(u) and all(access.allowed(db,u,KIND,k,owner) for k in ("Value","Edit","Notes")) else None,
            sheet=sheet, profile={**meta, "facts": facts},
            key=row.asset_key,
            history=history,
            version=r.version,
        )

    @app.get("/api/v1/assets/{rid}/repairs")
    def repair_history(rid: int, u=Depends(current), db=Depends(database)):
        from .handover import require_issuer

        require_issuer(db, u)
        # A single-workspace installation only rolls out this new read endpoint
        # to the pinned workspace. Use the authenticated profile, never the URL.
        pinned = os.getenv("CRM_SIGNIN_WORKSPACE", "").strip().lower()
        company = db.info["company"]["profile"]
        if pinned:
            check(pinned in (company.get("slug"), company.get("code")),
                  "Asset unavailable.", 404)
        device(db, u, rid, "Notes")
        # Keep the internal repair queue's scope. Never include private notes,
        # other employee requests or the full mobile report payload.
        rows = sql(
            db,
            """select m.id, m.at, m.summary, m.details
               from mobile_reports m
               where m.kind='IT Support' and m.employee<>:actor
                 and m.details->>'direct'='true' and m.details->>'asset'=:rid
                 and not exists (select 1 from archived_records where record=:record)
               order by m.at desc, m.id""",
            actor=u.id, rid=str(rid), record=rid,
        )
        tickets = []
        for row in rows:
            details = row.details
            tickets.append(dict(
                id=row.id, created=row.at, summary=row.summary,
                updated=details.get("updated") or row.at,
                status=details.get("state") or "New",
                priority=details.get("priority"), engineer=details.get("agent"),
                version=details.get("version", 0),
                messages=[
                    {key: message.get(key) for key in ("at", "actor", "action", "message")}
                    for message in details.get("messages", [])
                ],
            ))
        return tickets

    @app.post("/api/v1/assets/{rid}/service")
    def service(rid: int, data: Service, u=Depends(current), db=Depends(database)):
        r, _ = device(db, u, rid, "Edit", "Notes")
        enterprise.guard_edit(db, r)
        event(db, u, rid, "Service", data.note)
        log(db, u, f"Service recorded · IT assets #{rid}")
        db.commit()
        return {"ok": True}

    @app.post("/api/v1/assets/jobs/create")
    def queue(data: Job, u=Depends(current), db=Depends(database)):
        auth(db, u, "Export")
        for rid in sorted(set(data.ids)):
            device(db, u, rid, "Export")
            check(
                sql(db, """select asset_key from records where id=:r and not exists
                    (select 1 from asset_store where key='qr/token/'||records.id and data->>'token'='')""", r=rid).scalar(),
                "Generate QR links before printing.",
                409,
            )
        check(
            data.printer == "Browser" or data.printer in printers(db),
            "Printer unavailable.",
            422,
        )
        key = "job/" + str(data.id)
        value = dict(**data.model_dump(mode="json"), status="Pending", user=u.id)
        check(
            sql(
                db,
                """insert into asset_store(key,actor,data) values(:k,:u,cast(:v as jsonb))
           on conflict do nothing returning key""",
                k=key,
                u=u.id,
                v=json.dumps(value),
            ).first(),
            "Print request already queued.",
            409,
        )
        log(db, u, f"Queued {len(data.ids)*data.copies} asset labels")
        db.commit()
        return value

    @app.post("/api/v1/assets/jobs/{job}")
    def complete(
        job: uuid.UUID,
        data: Completion,
        request: Request,
        u=Depends(current),
        db=Depends(database),
    ):
        auth(db, u, "Export")
        key = "job/" + str(job)
        value = stored(db, key, True)
        check(value and value["user"] == u.id)
        check(
            value["status"] in ("Pending", "Dialog opened"),
            "Print job already handled.",
            409,
        )
        for rid in value["ids"]:
            device(db, u, rid, "Export")
        if data.status == "Dispatch":
            check(
                request.client.host in ("127.0.0.1", "::1")
                and value["printer"] in printers(db)
                and value["status"] == "Pending"
            )
            check(len(data.pages) == len(value["ids"]), "Invalid page count.", 422)
            from .label_printer import send

            value["status"] = "Dispatching"
            put(db, u, key, value)
            # Commit a claim before contacting the spooler to avoid replays on timeout.
            tenant = db.info["tenant"]
            uid = u.id
            db.commit()
            try:
                send(tenant, value["printer"], data.pages, value["copies"])
                value["status"] = "Spooled"
            except Exception:
                value["status"] = "Check printer"
            from .tenancy import enter

            enter(db, tenant)
            u = db.get(Employee, uid)
        else:
            check(value["printer"] == "Browser" or data.status == "Failed")
            value["status"] = data.status
        put(db, u, key, value)
        for rid in set(value["ids"]):
            event(
                db,
                u,
                rid,
                "Sticker · " + value["status"],
                str(value["copies"]) + " copies",
            )
        log(db, u, "Label job " + str(job) + " · " + value["status"])
        db.commit()
        return value


class Settings(Strict):
    scanFields: list[ScanField] | None = Field(None,max_length=30)
    columns: int=Field(0,ge=0,le=50)
    rows: int=Field(0,ge=0,le=50)
    sheetWidth: float=Field(210,ge=12,le=420)
    sheetHeight: float=Field(297,ge=12,le=600)
    qrFields: list[Literal["title", "org", "type", "make", "model", "serial",
                           "condition", "warrantyEnd", "location", "floor", "department"]] = Field(
        default_factory=lambda: ["type", "make", "model", "serial"], max_length=11)
    version: int = 0
    templates: dict[str, Label] = Field(default_factory=dict, max_length=40)
    defaults: dict[str, str] = Field(default_factory=dict, max_length=100)
    fields: dict[str, list[str]] = Field(default_factory=dict, max_length=100)
    auto: bool = False
    printer: str = Field("Browser", max_length=150)
    paper: Literal["Label", "A4","A5","Custom"] = "Label"
    margin: float = Field(8, ge=0, le=30)
    gap: float = Field(3, ge=0, le=20)

    @model_validator(mode="after")
    def valid(self):
        if len(set(self.qrFields)) != len(self.qrFields):
            raise ValueError("Duplicate QR fields")
        if len(self.model_dump_json()) > 3000000:
            raise ValueError("Too many templates")
        for names in self.fields.values():
            if len(names) > 25 or any(
                not x or len(x) > 64 or re.search("password|secret|token", x, re.I)
                for x in names
            ):
                raise ValueError("Custom fields")
        return self


class Draft(Strict):
    hardware: dict | None = None
    state: dict[str, str]
    profile: Profile
    origin: int | None = None

    @model_validator(mode="after")
    def small(self):
        if len(json.dumps(self.state)) > 60000:
            raise ValueError("Draft too large")
        return self


class Identify(Strict):
    ids: list[int] = Field(min_length=1, max_length=500)
    confirm: bool = False
    versions: dict[str, int] = {}


class Service(Strict):
    note: str = Field(min_length=1, max_length=1500)


class Job(Strict):
    id: uuid.UUID
    ids: list[int] = Field(min_length=1, max_length=250)
    printer: str = Field(max_length=150)
    copies: int = Field(ge=1, le=50)
    paper: Literal["Label", "A4","A5","Custom"]
    test: bool = False


class Page(Strict):
    data: str = Field(max_length=4000000)
    width: float = Field(ge=12, le=200)
    height: float = Field(ge=12, le=280)


class Completion(Strict):
    status: Literal["Failed", "Dialog opened", "Printed", "Cancelled", "Dispatch"]
    pages: list[Page] = Field(default_factory=list, max_length=250)


def enforce_storage(db):
    from . import saas
    from .tenancy import check

    saas.lock(db, db.info["tenant"])
    used = db.scalar(
        text(
            """select coalesce((select sum(octet_length(content)) from company_files),0)
     +coalesce((select octet_length(settings->'profile'->>'logo') from company_info order by revision desc limit 1),0)
     +coalesce((select sum(octet_length(asset_profile::text)) from records where asset_profile is not null),0)
     +coalesce((select sum(octet_length(details::text)) from asset_components),0)
     +coalesce((select sum(octet_length(data::text)) from asset_store where key not like 'job/%'),0)"""
        )
    )
    check(
        used <= db.info["license"]["storage"] * 1048576,
        "Storage allowance exceeded.",
        409,
    )


def event(db, user, rid, action, note=""):
    from .main import now

    db.execute(
        text(
            """update records set asset_history=coalesce(asset_history,'[]'::jsonb)||cast(:v as jsonb)
        where id=:r"""
        ),
        dict(
            r=rid,
            v=json.dumps([dict(at=now(), actor=user.name, action=action, note=note)]),
        ),
    )


def save(db, user, data, rid, new, old, notes, value, assign):
    from .tenancy import sql, check
    from .main import Employee

    meta = data.profile
    a = data.asset
    if not a or a.mode != "Device":
        check(not meta, "A profile needs an individual device.", 422)
        return
    key, previous = sql(
        db, "select asset_key,asset_profile from records where id=:r", r=rid
    ).one()
    previous = previous or {}
    if old and old.get("tag") and old["tag"] != a.tag:
        event(db, user, rid, "Asset ID changed", old["tag"] + " → " + a.tag)
    detail = meta.model_dump(mode="json") if meta else previous
    facts = detail.get("facts", {})
    prior = previous.get("facts", {})
    if meta:
        if user.role not in ("MD",ADMIN):
            old_label=previous.get("label") or {}
            for part in ("scanFields","uid","revision","createdAt","createdBy","updatedAt","archived"):
                if part in old_label:
                    detail["label"][part]=old_label[part]
                else:
                    detail["label"].pop(part,None)
        check(not key or str(key) == str(meta.key), "QR links cannot be changed.", 409)
        for k in [
            "purchaseDate",
            "warrantyStart",
            "warrantyEnd",
            "amcStart",
            "amcEnd",
            "assignedDate",
        ]:
            if facts.get(k):
                try:
                    date.fromisoformat(facts[k])
                except ValueError:
                    raise HTTPException(422, "Invalid date.")
        for begin, end in [("warrantyStart", "warrantyEnd"), ("amcStart", "amcEnd")]:
            check(
                not facts.get(begin)
                or not facts.get(end)
                or facts[end] >= facts[begin],
                "Expiry cannot precede start.",
                422,
            )
        if not value:
            check(not (facts.keys() & FINANCE), "Financial access required.")
            facts.update({k: v for k, v in prior.items() if k in FINANCE})
        elif "price" in facts or "gst" in facts:
            try:
                price = Decimal(facts.get("price") or "0")
                gst = Decimal(facts.get("gst") or "0")
                check(
                    0 <= price <= 2000000000 and 0 <= gst <= 100,
                    "Check price and GST.",
                    422,
                )
                total = (price * a.quantity * (1 + gst / 100)).quantize(
                    Decimal(".01"), rounding=ROUND_HALF_UP
                )
                check(total <= 2000000000, "Total is too high.", 422)
                facts["total"] = str(total)
                check(
                    data.amount
                    == int(total.quantize(Decimal(1), rounding=ROUND_HALF_UP)),
                    "Check the asset total.",
                    422,
                )
            except (InvalidOperation, OverflowError):
                raise HTTPException(422, "Invalid cost.")
        if not notes:
            check(
                not any(k in SENSITIVE or k.startswith("custom:") for k in facts),
                "Notes access required.",
            )
            facts.update(
                {
                    k: v
                    for k, v in prior.items()
                    if k in SENSITIVE or k.startswith("custom:")
                }
            )
        if not (notes and value):
            check(all(x["kind"] == "Asset photograph" for x in detail["files"]))
            detail["files"] += [
                f for f in previous.get("files", []) if f["kind"] != "Asset photograph"
            ]
        if facts.get("employeeId"):
            from . import enterprise

            check(
                facts["employeeId"].isdigit() and len(facts["employeeId"]) < 10,
                "Invalid employee.",
                422,
            )
            person = db.get(Employee, int(facts["employeeId"]))
            check(
                person
                and person.name == a.custodian
                and enterprise.active(db, person.id),
                "Choose an active employee.",
                422,
            )
    moved = [
        k
        for k in ("location", "department", "floor", "area", "division")
        if (old or {}).get(k, "") != getattr(a, k)
    ]
    moved += [
        k
        for k in ("building", "rack", "siteBranch")
        if prior.get(k, "") != facts.get(k, "")
    ]
    assigned = (old or {}).get("custodian", "") != a.custodian or prior.get(
        "employeeId", ""
    ) != facts.get("employeeId", "")
    if meta and (
        meta.operation == "Assign" or (meta.operation == "Transfer" and assigned)
    ):
        check(assign, "Assignment permission required.")
        check(
            facts.get("employeeId") and data.stage == "Assigned",
            "Choose an active employee and Live status for handover.",
            422,
        )
    if assigned or (moved and not new):
        check(assign, "Assignment permission required.")
    if not new and not assign:
        check(
            all(prior.get(k, "") == facts.get(k, "") for k in PLACEMENT),
            "Assignment permission required.",
        )
    if assigned or (moved and not new):

        def where(item, more):
            return " · ".join(
                [
                    item.get("custodian") or "Unassigned",
                    *[
                        v
                        for v in (
                            more.get("siteBranch"),
                            item.get("location"),
                            item.get("department"),
                            more.get("building"),
                            item.get("floor"),
                            item.get("area"),
                            more.get("rack"),
                        )
                        if v
                    ],
                ]
            )

        event(
            db,
            user,
            rid,
            (
                "Transfer"
                if not new and (not assigned or (old or {}).get("custodian"))
                else "Assignment"
            ),
            where(old or {}, prior) + " → " + where(a.model_dump(), facts),
        )
    if meta or not key:
        try:
            sql(
                db,
                "update records set asset_key=:k,asset_profile=cast(:d as jsonb) where id=:r",
                k=meta.key if meta else uuid.uuid4(),
                d=json.dumps(detail),
                r=rid,
            )
        except IntegrityError as exc:
            raise HTTPException(409, "This asset was already registered.") from exc
        if new and meta:
            sql(
                db,
                "delete from asset_store where key=:k and data->'draft'->'profile'->>'key'=:value",
                k=f"draft/{user.id}",
                value=str(meta.key),
            )
        enforce_storage(db)
    event(db, user, rid, "Registered" if new else "Edited", a.tag + " · " + data.stage)
