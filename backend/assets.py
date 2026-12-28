"""Tenant asset details and counts for equipment awaiting individual tags."""

import json
import os


def qr_workspace(db):
    """Use authenticated company metadata, never a client-provided workspace."""
    pinned = os.getenv("CRM_SIGNIN_WORKSPACE", "").strip().lower()
    company = db.info.get("company", {}).get("profile", {})
    return bool(db.info.get("tenant")) and (not pinned or pinned == company.get("slug"))
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

KIND = "IT assets"
STATES = {
    "Assigned": "LIVE",
    "In stock": "STOCK",
    "Stock fault": "STOCK_FAULT",
    "Under repair": "REPAIR",
    "Retired": "RETIRED",
    "Balance": "BALANCE",
}
PRIVATE = {
    "login",
    "userAccount",
    "adminAccount",
    "ip",
    "physicalIp",
    "lan",
    "wlan",
    "comments",
    "remarks",
}
COLUMNS = {
    "group": "Group",
    "type": "Type",
    "mode": "Entry type",
    "tag": "Asset ID",
    "serial": "Asset Serial No.",
    "condition": "Asset Condition",
    "issue": "Fault / issue",
    "custodian": "User Name",
    "location": "Work Location",
    "floor": "Floor",
    "department": "Department",
    "division": "Division",
    "area": "Room / Name & Dept",
    "make": "Make",
    "model": "Model",
    "mouse": "Mouse (Wireless / Wired)",
    "os": "OS",
    "lan": "LAN MAC address",
    "wlan": "WLAN MAC address",
    "remarks": "Remarks",
    "cpu": "CPU / Processor",
    "hdd": "HDD / GC",
    "ssd": "SSD",
    "ram": "RAM",
    "bag": "Bag",
    "comments": "Comments",
    "login": "Login",
    "userAccount": "User Acc",
    "adminAccount": "Admin Acc",
    "physicalIp": "Physical IP",
    "ip": "IP",
}


class Asset(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, str_max_length=180
    )
    group: str = Field(min_length=1, max_length=80)
    type: str = Field(min_length=1, max_length=80)
    mode: Literal["Device", "Balance", "License"] = "Device"
    tag: str = Field("", max_length=120)
    serial: str = ""
    quantity: int = Field(1, ge=1, le=100000)
    condition: str = ""
    issue: str = ""
    custodian: str = ""
    location: str = ""
    floor: str = ""
    department: str = ""
    division: str = ""
    area: str = ""
    make: str = ""
    model: str = ""
    mouse: str = ""
    os: str = ""
    cpu: str = ""
    hdd: str = ""
    ssd: str = ""
    ram: str = ""
    bag: str = ""
    lan: str = ""
    wlan: str = ""
    login: str = ""
    userAccount: str = ""
    adminAccount: str = ""
    ip: str = ""
    physicalIp: str = ""
    remarks: str = Field("", max_length=1500)
    comments: str = Field("", max_length=3000)
    live: int = Field(0, ge=0, le=10000000)
    stock: int = Field(0, ge=0, le=10000000)
    faulty: int = Field(0, ge=0, le=10000000)


class Draw(BaseModel):
    record: int
    version: int
    bucket: Literal["live", "stock", "faulty"]


def migrate(engine):
    with engine.begin() as conn:
        run = conn.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        if run("select 1 from laya_control.migrations where version=6").scalar():
            return
        # Keep details with the original record so approvals, archive, RLS and snapshots stay aligned.
        run("alter table laya_shared.records add column asset jsonb")
        for key in ("tag", "serial"):
            run(f"""create unique index asset_{key} on laya_shared.records
              (tenant_id,lower(asset->>'{key}')) where asset->>'{key}'<>'' """)
        run("insert into laya_control.migrations(version) values(6)")


def check(value, message, code=422):
    if not value:
        raise HTTPException(code, message)


def validate(a, stage):
    check(stage in STATES, "Choose an asset status.")
    if a.mode == "Device":
        check(
            a.tag and stage != "Balance", "A device needs its own asset ID and status."
        )
        check(not (a.live or a.stock or a.faulty), "Each tagged device counts once.")
    else:
        check(
            stage == "Balance" and not (a.tag or a.serial),
            "Use quantities for an untagged balance or license.",
        )
        check(
            a.faulty <= a.stock and (a.mode != "License" or not a.faulty),
            "Faults must be part of the equipment stock.",
        )
    check(
        not any(
            isinstance(v, str) and any(ord(c) < 32 and c not in "\n\t\r" for c in v)
            for v in a.model_dump().values()
        ),
        "Remove invalid characters.",
    )


def fixed_group(db):
    if not db.info.get("tenant"):
        return None
    if "inventory_group" not in db.info:
        db.info["inventory_group"] = db.scalar(text(
            "select data->>'name' from asset_store where key='inventory/group'"
        ))
    return db.info["inventory_group"]


def persist(db, rid, a, stage, notes=True):
    a.group = fixed_group(db) or a.group
    validate(a, stage)
    values = a.model_dump()
    if not notes:
        check(
            not PRIVATE.intersection(a.model_fields_set),
            "Restricted asset fields.",
            403,
        )
        for k in PRIVATE:
            values.pop(k)
    try:
        db.execute(
            text(
                """update records set asset=coalesce(asset,'{}'::jsonb) || cast(:v as jsonb)
            where id=:id and kind='IT assets'"""
            ),
            dict(v=json.dumps(values), id=rid),
        )
    except IntegrityError as exc:
        raise HTTPException(
            409,
            "Asset ID or serial number already registered. Check archived assets too.",
        ) from exc


def attach(db, visible):
    if not any(r["kind"] == KIND for r in visible.values()):
        return
    for rid, asset, key, imported in db.execute(
        text(
            "select id,asset,asset_key,exists(select 1 from audit a where a.action like 'Operator sheet import% #'||records.id||' %') from records where kind='IT assets' and asset is not null"
        )
    ):
        row = visible.get(rid)
        if row:
            row["imported"] = imported
            row["assetKey"] = str(key) if key else None
            row["asset"] = {
                k: v
                for k, v in asset.items()
                if k not in PRIVATE or "Notes" in row["actions"]
            }
    if qr_workspace(db):
        for rid, token, label, facts in db.execute(text("""
            select r.id,s.data->>'token',r.asset_profile->'label',r.asset_profile->'facts'
            from records r left join asset_store s on s.key='qr/token/'||r.id
            where r.kind='IT assets' and r.asset_key is not null""")):
            row=visible.get(rid)
            if row:
                row["qrToken"]=token
                row["qrDesign"]=(label or {}).get("design")
                row["qrDates"]={k:(facts or {}).get(k) for k in ("siteBranch","purchaseDate","warrantyEnd")
                                 if k!="purchaseDate" or "Value" in row["actions"]}
    for key, source in db.execute(text(
        "select key,data from asset_store where key like 'equipment/%'"
    )):
        row = visible.get(int(key.split('/')[1]))
        if not row or "asset" not in row:
            continue
        row["imported"] = True
        row["sheet"] = {k: source[k] for k in (
            "legacy", "originalTag", "row", "status", "ownership", "parts"
        )}
        # A manual change to accessories supersedes their original label list.
        if any(row["asset"].get(k, "") != source[k] for k in ("mouse", "bag")):
            row["sheet"]["parts"] = []


def save_detail(
    db, user, data, rid, is_new, notes_allowed, value_allowed, assign_allowed, excel=False
):
    from . import enterprise, operations
    from .main import Record, log

    check(
        db.info.get("tenant") and data.kind == KIND,
        "Asset details require an IT asset.",
    )
    a = data.asset
    old = db.execute(
        text("select asset from records where id=:r"), dict(r=rid)
    ).scalar()
    if not is_new and data.stage != "In stock":
        from .asset_navigation import reserved
        check(not reserved(db, rid), "Release this reservation before changing state.", 409)
    if not a:
        check(
            not old and data.stage != "Balance" and not data.draw and not data.profile,
            "This record requires asset details.",
        )
        return
    check(not old or old["mode"] == a.mode, "The entry type cannot change.")
    a.group = fixed_group(db) or a.group
    if a.mode == "Device" and (not old or a.tag != old.get("tag")):
        check(a.tag.isprintable(), "Use a printable asset ID without line breaks.")
    check(
        a.mode == "Device" or not is_new or a.live + a.stock > 0,
        "Enter at least one unit.",
    )
    operations.require(db, user, db.get(Record, rid), "Create" if is_new else "Edit")
    check(
        a.quantity == 1 or (not a.serial and not data.draw and a.mode == "Device"),
        "Serialized or individually tagged stock has quantity one.",
    )
    if data.draw:
        draw = data.draw
        check(
            is_new and a.mode == "Device" and rid != draw.record,
            "Only a new device can use a balance.",
        )
        parent = db.get(Record, draw.record, with_for_update=True)
        check(parent and parent.kind == KIND, "Balance unavailable.", 403)
        operations.require(db, user, parent, "Edit")
        enterprise.guard_edit(db, parent)
        check(
            parent.version == draw.version,
            "Balance changed. Refresh and try again.",
            409,
        )
        raw = db.execute(
            text("select asset from records where id=:r"), dict(r=parent.id)
        ).scalar()
        check(
            raw
            and raw["mode"] == "Balance"
            and (raw["group"], raw["type"]) == (a.group, a.type),
            "Choose a matching equipment balance.",
        )
        b = Asset(**raw)
        if draw.bucket == "live":
            b.live -= 1
        else:
            b.stock -= 1
            if draw.bucket == "faulty":
                b.faulty -= 1
        check(
            b.live >= 0 and 0 <= b.faulty <= b.stock,
            "No remaining units in this category.",
            409,
        )
        parent.version += 1
        persist(db, parent.id, b, parent.stage)
        enterprise.track(db, parent.id, user.id)
        log(
            db,
            user,
            f"Itemized {draw.bucket} unit from asset balance #{parent.id} as #{rid}",
        )
    persist(db, rid, a, data.stage, notes_allowed)
    from . import asset_profiles, hardware
    hardware.apply(db,user,rid,data,old,excel)
    asset_profiles.save(
        db, user, data, rid, is_new, old, notes_allowed, value_allowed, assign_allowed
    )


def export_rows(records):
    cols = [
        "Record",
        "Name",
        *COLUMNS.values(),
        "Legacy ID", "Source status", "Ownership",
        "Status",
        "Total",
        "Live",
        "Stock",
        "Stock fault",
        "Branch",
        "Owner",
        "Due",
        "Value",
        "Notes",
    ]

    totals = {}

    def values(row):
        a = row.get("asset", {})
        stage = row["stage"]
        counts = [
            1,
            int(stage == "Assigned"),
            int(stage in ("In stock", "Stock fault")),
            int(stage == "Stock fault"),
        ]
        if stage == "Balance":
            counts = [a["live"] + a["stock"], a["live"], a["stock"], a["faulty"]]
        if stage != "Balance":
            counts = [n * a.get("quantity", 1) for n in counts]
        key = (
            "Software" if a.get("mode") == "License" else "Equipment",
            a.get("group", "Unspecified"),
            a.get("type", "Unspecified"),
        )
        subtotal = totals.setdefault(key, [0] * 6)
        for idx, value in enumerate(
            [*counts, counts[0] * int(stage == "Under repair"), counts[0] * int(stage == "Retired")]
        ):
            subtotal[idx] += value
        return [
            row["id"],
            row["title"],
            *[a.get(k, "") for k in COLUMNS],
            *[row.get("sheet", {}).get(k, "") for k in ("legacy", "status", "ownership")],
            STATES.get(stage, stage),
            *counts,
            *[row.get(k, "") for k in ("branch", "person", "due", "amount", "notes")],
        ]

    details = [
        values(row)
        for row in records
        if row["kind"] == KIND and "Export" in row["actions"]
    ]
    summary = (
        [
            "Category",
            "Group",
            "Type",
            "Total count",
            "Live count",
            "Stock count",
            "Faults in stock",
            "Under repair",
            "Retired",
        ],
        [[*key, *totals[key]] for key in sorted(totals)],
    )
    return cols, details, summary
