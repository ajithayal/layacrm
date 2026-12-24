"""Configuration and versioned hardware for the existing IT asset register."""

import base64
import ipaddress
import json
import re
import uuid
from datetime import date, datetime, time
from pathlib import Path
from decimal import Decimal, InvalidOperation
from typing import Literal

from fastapi import Depends, HTTPException
from pydantic import Field, ValidationError

from . import access, asset_profiles as ap, operations, saas
from .main import app, engine, current, database, log, now, Record
from .tenancy import Strict, check, sql

CAT = json.loads(Path(__file__).with_name("part_catalog.json").read_text())
FIELDS = sum(CAT["fields"].values(), [])
STATUS = [
    "Installed",
    "Available Spare",
    "In Stock",
    "Faulty",
    "Under Repair",
    "Under RMA",
    "Waiting for Part",
    "Replaced",
    "Removed",
    "Returned to Vendor",
    "Scrapped",
    "Disposed",
]
END = set(STATUS[7:])
PRESENT = {"Installed", "Faulty", "Waiting for Part"}
FILES = {"File Attachment", "Document Upload", "Image Upload"}
UNITS = "MB GB TB PB MHz GHz Mbps Gbps Watts kW VA kVA Inches Quantity".split()
DEFAULTS = {
    "Server": "Server Type|Service Tag|Product Number|Processor Quantity|Core Count|Storage|RAID Controller|RAID Level|RAID Usable Capacity|GPU|NIC|HBA|Rack Unit|Hostname|Management IP|iLO / iDRAC Details",
    "Desktop": "Motherboard|Graphics Card|Monitor|Keyboard|Hostname|IP Address",
    "Laptop": "Service Tag|Display Size|Graphics Card|Battery Serial Number|Charger Serial Number|Docking Station",
    "Switch": "Switch Type|Uplink Ports|SFP Port Count|PoE Budget|VLAN Details|Firmware Version|Stacking Details|Rack Number|Management IP",
    "Firewall": "Appliance ID|Management IP|WAN Details|LAN Details|Fiber Ports|High Availability Status|License Reference|Subscription Expiry|Support Contract|Power Supply Details",
    "NAS": "Storage Type|Controller Details|Controller Serial Numbers|Occupied Disk Bays|Available Disk Bays|Disk Capacity|Raw Capacity|Usable Capacity|Cache Memory|Network Interfaces|Fibre Channel Ports|Management IP|Storage Protocols|Power Supply Details",
    "Printer": "Printer Type|Color / Monochrome|Toner Details|Drum Unit|Page Counter",
    "UPS": "Output Voltage|Battery Type|Battery Quantity|Battery Capacity|Battery Installation Date|Battery Replacement Date|Load Percentage|Maintenance Details",
    "Monitor": "Panel Type|HDMI Ports|DisplayPort|Power Adapter Serial Number",
    "CCTV Camera": "Camera Type|NVR Reference|Channel Number|Installation Location",
    "Software License": "Software Name|Publisher|Version|License Type|License Reference|Purchased Quantity|Allocated Quantity|Available Quantity|Subscription Start Date|Subscription End Date|Renewal Date|Assigned Assets|Assigned Users",
    "Other Equipment": "",
}
ALIASES = {
    "Network Switch": "Switch",
    "Storage / NAS / SAN": "NAS",
    "Storage / NAS": "NAS",
    "CCTV": "CCTV Camera",
    "Printers": "Printer",
}
with engine.begin() as conn:
    run = conn.exec_driver_sql
    run("select pg_advisory_xact_lock(739125020)")
    if not run("select to_regclass('laya_shared.asset_components')").scalar():
        run(
            """create table laya_shared.asset_components(
        tenant_id uuid not null default nullif(current_setting('laya.tenant',true),'')::uuid,
        id uuid not null, asset_id integer not null, version integer not null check(version>0),
        details jsonb not null check(jsonb_typeof(details)='object'), serial_key text,
        primary key(tenant_id,id), unique(tenant_id,serial_key),
        foreign key(tenant_id,asset_id) references laya_shared.records(tenant_id,id))"""
        )
        run(
            "create index component_parent on laya_shared.asset_components(tenant_id,asset_id)"
        )
        run("alter table laya_shared.asset_components enable row level security")
        run("alter table laya_shared.asset_components force row level security")
        run("""create policy component_scope on laya_shared.asset_components using
        (tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid)""")
        run(
            "grant select,insert,update,delete on laya_shared.asset_components to laya_workspace_v1"
        )

    # A read-only projection. No second copy of inventory, profiles or files.
    if not run("select to_regclass('laya_shared.asset_register')").scalar():
        run(
            """create view laya_shared.asset_register with (security_invoker=true) as
        select r.tenant_id,r.id as asset_id,r.asset_key,r.title,r.stage,r.version,r.owner,
               a.record is not null as deleted,a.at as deleted_at,r.asset,r.asset_profile,
               r.asset_history,r.notes,r.amount,r.due,r.created,
               f.data as custom_fields,
               coalesce((select jsonb_agg(c.details||jsonb_build_object('id',c.id,'version',c.version) order by c.id)
                        from laya_shared.asset_components c where c.tenant_id=r.tenant_id and c.asset_id=r.id),'[]') as components,
               coalesce((select jsonb_agg(e.data order by e.changed) from laya_shared.asset_store e
                        where e.tenant_id=r.tenant_id and (e.key like 'hardware/event/'||r.id||'/%'
                        or e.key like 'hardware/category/'||r.id||'/%')),'[]') as hardware_history
        from laya_shared.records r
        left join laya_shared.archived_records a on a.tenant_id=r.tenant_id and a.record=r.id
        left join laya_shared.asset_store f on f.tenant_id=r.tenant_id and f.key='hardware/fields/'||r.id
        where r.kind='IT assets' and r.tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid"""
        )
        run("grant select on laya_shared.asset_register to laya_workspace_v1")


def guard(db, user, *actions, owner=None):
    check(
        db.info.get("tenant")
        and user.role in (ap.ADMIN, "MD")
        and all(
            access.allowed(db, user, ap.KIND, x, owner)
            for x in ("View", "Notes", "Value", *actions)
        ),
        "Asset management permission required.",
    )


def store(db, user, key, data):
    sql(
        db,
        """insert into asset_store(key,actor,data) values(:k,:u,cast(:v as jsonb))
        on conflict(tenant_id,key) do update set data=excluded.data,actor=excluded.actor,changed=now()""",
        k=key,
        u=user.id,
        v=json.dumps(data, allow_nan=False),
    )


def read(db, key):
    return sql(db, "select data from asset_store where key=:k", k=key).scalar()


class Condition(Strict):
    field: str
    op: Literal[
        "Equals",
        "Not Equals",
        "Contains",
        "Greater Than",
        "Less Than",
        "Is Empty",
        "Is Not Empty",
    ]
    value: str = ""


class Rule(Strict):
    when: list[Condition] = Field(min_length=1, max_length=20)
    logic: Literal["AND", "OR"] = "AND"
    action: Literal[
        "Show", "Hide", "Mandatory", "Optional", "Read only", "Default", "Filter"
    ]
    value: str = ""


class Definition(Strict):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{0,62}$")
    label: str = Field(min_length=1, max_length=100)
    kind: str = "Single Line Text"
    group: str = "Specifications"
    description: str = ""
    placeholder: str = ""
    help: str = ""
    default: str = ""
    category: str = ""
    sub: str = ""
    part: str = ""
    roles: list[str] = []
    options: list[str] = []
    unit: str = ""
    calculation: str = ""
    minimum: str = ""
    maximum: str = ""
    rules: list[Rule] = []
    required: bool = False
    unique: bool = False
    readonly: bool = False
    active: bool = True
    search: bool = True
    filter: bool = True
    sort: bool = True
    listing: bool = False
    details: bool = True
    add: bool = True
    edit: bool = True
    template: bool = True
    importable: bool = True
    export: bool = True
    bulk: bool = True
    report: bool = True
    width: int = Field(1, ge=1, le=3)


def draft_fields(draft):
    if not draft:
        return []
    return draft["fields"] if "fields" in draft else [draft["field"]]


def field_identity(f):
    return tuple(f[k] for k in ("category", "sub", "part", "key"))


class Schema(Strict):
    version: int = 0
    categories: dict[str, list[str]]
    types: dict[str, list[str]]
    allowed: dict[str, list[str]] = {}
    groups: list[str]
    units: list[str]
    fields: list[Definition]
    serial: Literal["Serial", "Manufacturer", "Manufacturer and type"] = "Serial"


def defaults():
    items = {}
    for category, names in DEFAULTS.items():
        for name in filter(None, names.split("|")):
            key = re.sub("[^a-z0-9]+", "_", name.lower())
            kind = (
                "Date"
                if name.endswith(("Date", "Expiry"))
                else (
                    "IP Address"
                    if name.endswith(" IP")
                    else (
                        "Percentage"
                        if "Percentage" in name
                        else (
                            "Number"
                            if name.endswith(("Quantity", "Count", "Bays", "Counter"))
                            else "Single Line Text"
                        )
                    )
                )
            )
            items[category, key] = Definition(
                key=key, label=name, kind=kind, category=category
            )
    return Schema(
        categories={k: [] for k in [*DEFAULTS, *ALIASES]},
        types=CAT["types"],
        groups=["Specifications", "General", "Warranty", "Service"],
        units=UNITS,
        fields=list(items.values()),
    ).model_dump()


def schema(db):
    return read(db, "hardware/config") or defaults()


def credential_field(key, label):
    return re.search(
        r"password|passphrase|secret|token|(?:private|api|access|ssh|encryption)[ _-]*key",
        key + " " + label,
        re.I,
    )


def applicable(cfg, category, sub="", part="", role=None, include_retired=False):
    result = {}
    for row in sorted(
        cfg["fields"],
        key=lambda f: bool(f["category"]) + 2 * bool(f["sub"]) + 4 * (f["part"] != "*"),
    ):
        if (
            row["category"] in ("", category, ALIASES.get(category, category))
            and row["sub"] in ("", sub)
            and (row["part"] == part or (part and row["part"] == "*"))
        ):
            result[row["key"]] = row
    return {
        k: v
        for k, v in result.items()
        if (v["active"] or include_retired)
        and (not role or not v["roles"] or role in v["roles"])
    }


def matches(c, values):
    v = str(values.get(c["field"], ""))
    x = c["value"]
    op = c["op"]
    if op in ("Greater Than", "Less Than"):
        try:
            return float(v) > float(x) if op == "Greater Than" else float(v) < float(x)
        except ValueError:
            return False
    return {
        "Equals": v == x,
        "Not Equals": v != x,
        "Contains": x in v,
        "Is Empty": not v,
        "Is Not Empty": bool(v),
    }[op]


def resolve(f, values):
    f = dict(f, show=True)
    for rule in f["rules"]:
        yes = (all if rule["logic"] == "AND" else any)(
            matches(c, values) for c in rule["when"]
        )
        action = rule["action"]
        if action == "Show":
            f["show"] = yes
        if not yes:
            continue
        if action == "Hide":
            f["show"] = False
        if action in ("Mandatory", "Optional"):
            f["required"] = action == "Mandatory"
        if action == "Read only":
            f["readonly"] = True
        if action == "Default":
            f["default"] = rule["value"]
        if action == "Filter":
            f["options"] = [v for v in f["options"] if v in rule["value"].split("|")]
    return f


def validate_value(f, v):
    k = f["kind"]
    ok = True
    try:
        if k in FILES:
            ap.Upload(
                name="upload",
                kind="Asset photograph" if k == "Image Upload" else "Other",
                data=v,
            )
        elif k in ("Number", "Currency", "Decimal", "Percentage", "Calculated Field"):
            n = Decimal(v)
            ok = (
                n.is_finite()
                and abs(n) < Decimal("1e20")
                and (k != "Number" or n == int(n))
                and (k != "Percentage" or 0 <= n <= 100)
            )
            if f.get("minimum"):
                ok = ok and n >= Decimal(f["minimum"])
            if f.get("maximum"):
                ok = ok and n <= Decimal(f["maximum"])
        elif k == "Date":
            date.fromisoformat(v)
        elif k == "Time":
            time.fromisoformat(v)
        elif k == "Date and Time":
            datetime.fromisoformat(v)
        elif k == "IP Address":
            ipaddress.ip_address(v)
        elif k == "MAC Address":
            ok = re.fullmatch(r"(?i)([0-9a-f]{2}[:-]){5}[0-9a-f]{2}", v)
        elif k == "Email Address":
            ok = re.fullmatch(r"\S+@\S+\.\S+", v)
        elif k == "Phone Number":
            ok = re.fullmatch(r"[0-9+(). -]{5,32}", v)
        elif k == "Website URL":
            ok = re.fullmatch(r"https?://[^\s/]+.*", v)
        elif k in ("Checkbox", "Yes / No", "Toggle Switch"):
            ok = v in ("Yes", "No")
        elif k in ("Radio Button", "Dropdown", "Multi-select Dropdown"):
            ok = set(v.split("|")) <= set(f["options"])
        elif k == "Capacity with Unit":
            ok = float(v) >= 0 and float(v) < 1e18
        elif k == "Repeating Field Group":
            ok = isinstance(json.loads(v), list)
    except (ValueError, InvalidOperation, OverflowError, ValidationError):
        ok = False
    check(ok, "Check " + f["label"] + " (" + k + ").", 422)


def validate_config(cfg, old):
    check(
        all(
            k in cfg["categories"] and set(v) <= set(cfg["categories"][k])
            for k, v in old["categories"].items()
        )
        and all(
            k in cfg["types"] and set(v) <= set(cfg["types"][k])
            for k, v in old["types"].items()
        )
        and set(old["groups"]) <= set(cfg["groups"])
        and set(old["units"]) <= set(cfg["units"]),
        "Preserve existing categories, types, groups and units.",
        409,
    )
    known = sum(cfg["types"].values(), [])
    check(
        all(
            k in cfg["categories"] and set(v) <= set(known)
            for k, v in cfg["allowed"].items()
        ),
        "Check category components.",
        422,
    )

    check(len(json.dumps(cfg)) < 1500000, "Configuration too large.", 422)
    seen = set()
    graph = {}
    for f in cfg["fields"]:
        key = f["key"]
        scope = (key, f["category"], f["sub"], f["part"])
        check(
            key not in ("constructor", "prototype")
            and not credential_field(key, f["label"])
            and scope not in seen
            and f["kind"] in CAT["kinds"],
            "Invalid or duplicate field " + key,
            422,
        )
        check(
            (not f["part"] or f["part"] == "*" or f["part"] in known)
            and f["group"] in cfg["groups"]
            and (not f["unit"] or f["unit"] in cfg["units"])
            and set(f["roles"]) <= {ap.ADMIN, "MD"},
            "Check group, unit, roles or component type.",
            422,
        )
        seen.add(scope)
        check(
            not f["sub"] or f["sub"] in cfg["categories"].get(f["category"], []),
            "Unknown subcategory.",
            422,
        )
        refs = graph.setdefault(key, set())
        actions = set()
        for r in f["rules"]:
            refs.update(c["field"] for c in r["when"])
            a = r["action"]
            group = {
                "Show": "visibility",
                "Hide": "visibility",
                "Mandatory": "required",
                "Optional": "required",
            }.get(a, a)
            check(
                group not in actions, "Combine conflicting rules with AND or OR.", 422
            )
            actions.add(group)
        if f["kind"] == "Calculated Field":
            terms = re.fullmatch(r"(\w+)\s*([+*/-])\s*(\w+)", f["calculation"])
            check(terms, "Use two keys, for example count * price.", 422)
            refs.update([terms[1], terms[3]])
    check(
        all(
            (f["key"], f["category"], f["sub"], f["part"]) in seen
            for f in old["fields"]
        ),
        "Disable existing fields instead of deleting them.",
        409,
    )
    remaining = set(graph)
    while remaining:
        ready = {k for k in remaining if not graph[k] & remaining}
        check(ready, "Circular field rules are not allowed.", 422)
        remaining -= ready


@app.get("/api/v1/assets/hardware/usage")
def usage(index: int, user=Depends(current), db=Depends(database)):
    guard(db, user, "Edit")
    cfg = schema(db)
    check(0 <= index < len(cfg["fields"]), "Choose a field.", 422)
    f = cfg["fields"][index]
    total = 0
    from .hardware_books import records

    for r in records(db, user, history=True):
        a = attributes(db, r.id)
        for row in parts(db, r.id) if f["part"] else [a]:
            definitions = applicable(
                cfg, r.asset["type"], a["sub"], row.get("Component Type", ""), user.role
            )
            if definitions.get(f["key"]) == f and row.get("values", {}).get(f["key"]):
                total += 1
    return {"total": total}


def serial_key(p, cfg):
    if p["Component Status"] in END:
        return None
    clean = lambda k: p.get(k, "").strip().casefold()
    serial = clean("Serial Number") or clean("OEM Serial Number")
    if not serial:
        return None
    return json.dumps(
        [
            serial,
            clean("Manufacturer") if cfg["serial"] != "Serial" else "",
            clean("Component Type") if cfg["serial"] == "Manufacturer and type" else "",
        ]
    )


@app.get("/api/v1/assets/hardware/schema")
def configuration(user=Depends(current), db=Depends(database)):
    guard(db, user, "Edit")
    cfg = schema(db)
    return dict(
        config=cfg,
        draft=read(db, f"forms/draft/{user.id}"),
        defaults=defaults(),
        fields=CAT["fields"],
        kinds=CAT["kinds"],
        statuses=STATUS,
        roles=["MD", ap.ADMIN],
        aliases=ALIASES,
        canExport=access.allowed(db, user, ap.KIND, "Export"),
    )


@app.put("/api/v1/assets/hardware/schema")
def configure(data: Schema, user=Depends(current), db=Depends(database)):
    guard(db, user, "Edit")
    saas.lock(db, db.info["tenant"])
    from .asset_flow import change

    change(db, user, "publish")
    prior = schema(db)
    check(
        prior["version"] == data.version,
        "Configuration changed. Refresh before saving.",
        409,
    )
    data.version += 1
    cfg = data.model_dump()
    validate_config(cfg, prior)
    if cfg["serial"] != prior["serial"]:
        rows = sql(db, "select id,details from asset_components").all()
        sql(db, "update asset_components set serial_key=null")
        for row in rows:
            set_serial(db, row.id, row.details, cfg)
    draft_key = f"forms/draft/{user.id}"
    draft = read(db, draft_key)
    if draft:
        pending = [f for f in draft_fields(draft) if f not in cfg["fields"]]
        if not pending:
            sql(db, "delete from asset_store where key=:k", k=draft_key)
        elif draft["base"] == prior["version"]:
            # Keep other drafts only against an unchanged field definition.
            before = {field_identity(f): f for f in prior["fields"]}
            after = {field_identity(f): f for f in cfg["fields"]}
            if all(
                before.get(field_identity(f)) == after.get(field_identity(f))
                for f in pending
            ):
                store(
                    db,
                    user,
                    draft_key,
                    dict(
                        base=data.version,
                        revision=draft["revision"] + 1,
                        fields=pending,
                    ),
                )
    store(db, user, "hardware/config", cfg)
    store(db, user, "hardware/schema/" + str(data.version), cfg)
    ap.enforce_storage(db)
    log(db, user, f"Updated asset configuration v{data.version}")
    db.commit()
    return cfg


from sqlalchemy.exc import IntegrityError


def set_serial(db, uid, p, cfg):
    try:
        sql(
            db,
            "update asset_components set serial_key=:s where id=:u",
            s=serial_key(p, cfg),
            u=uid,
        )
    except IntegrityError as exc:
        raise HTTPException(
            409,
            "Component serial already registered. Check other assets and deleted devices.",
        ) from exc


def parts(db, rid):
    return [
        dict(r.details, id=str(r.id), version=r.version)
        for r in sql(
            db,
            "select * from asset_components where asset_id=:r order by details->>'Installation Date',id",
            r=rid,
        )
    ]


def attributes(db, rid):
    return read(db, "hardware/fields/" + str(rid)) or {"values": {}, "sub": ""}


def filtered(cfg, user, cat, sub, part, values):
    defs = applicable(cfg, cat, sub, part, user.role)
    return {k: v for k, v in values.items() if k in defs}


def detail(db, user, rid, cat):
    cfg = schema(db)
    data = attributes(db, rid)
    sub = data["sub"]
    base = sql(db, "select asset,stage from records where id=:r", r=rid).one()
    context = dict(base.asset or {}, stage=base.stage, subcategory=sub)

    def expose(row, part=""):
        definitions = applicable(cfg, cat, sub, part, user.role, include_retired=True)
        values = row.get("values", {})
        visible = {k: v for k, v in values.items() if k in definitions}
        criteria = {**context, **(row if part else {}), **visible}
        row["retired"] = [
            dict(label=f["label"], value=visible[k], attachment=f["kind"] in FILES)
            for k, f in definitions.items()
            if not f["active"]
            and f.get("details", True)
            and visible.get(k)
            and all(
                condition["field"] in criteria
                for rule in f.get("rules", [])
                for condition in rule["when"]
            )
            and resolve(f, criteria)["show"]
        ]
        row["values"] = filtered(cfg, user, cat, sub, part, values)

    expose(data)
    data["parts"] = parts(db, rid)
    for part in data["parts"]:
        expose(part, part["Component Type"])
    return dict(data, version=cfg["version"])


def validate_fields(
    db, user, cfg, category, sub, part, changes, prior, base, ref, new, excel=False
):
    defs = applicable(cfg, category, sub, part, user.role)
    check(
        isinstance(changes, dict)
        and all(isinstance(v, str) and "\x00" not in v for v in changes.values()),
        "Invalid custom field values.",
        422,
    )
    # Values outside this form are never cleared by changing category or archiving a field.
    result = prior.copy()
    context = {
        **base,
        **{k: v for k, v in prior.items() if k in defs},
        **{k: v for k, v in changes.items() if k in defs},
    }
    for _ in range(len(defs) + 1):
        changed = False
        for k, f in defs.items():
            rule = resolve(f, context)
            if not rule["show"]:
                continue
            v = context.get(k, "")
            if not v and rule["default"] and new:
                v = rule["default"]
            if f["kind"] == "Auto-generated Number":
                v = prior.get(k) or str(ref)
            if f["kind"] == "Calculated Field":
                x, op, y = re.fullmatch(
                    r"(\w+)\s*([+*/-])\s*(\w+)", f["calculation"]
                ).groups()
                a, b = context.get(x, ""), context.get(y, "")
                v = ""
                if a and b:
                    try:
                        a, b = Decimal(a), Decimal(b)
                        v = str(
                            {
                                "+": lambda: a + b,
                                "-": lambda: a - b,
                                "*": lambda: a * b,
                                "/": lambda: a / b,
                            }[op]()
                        )
                    except ArithmeticError:
                        check(False, "Invalid calculation for " + f["label"], 422)
            if v != context.get(k, ""):
                changed = True
                context[k] = v
        if not changed:
            break
    for k, f in defs.items():
        f = resolve(f, context)
        if not f["show"]:
            continue
        v = context.get(k, "").strip()
        if (
            k in changes
            and changes[k] != prior.get(k, "")
            and f["kind"] not in ("Calculated Field", "Auto-generated Number")
        ):
            check(
                (not f["readonly"] or v == f["default"])
                and f["add" if new else "edit"]
                and (not excel or (f["importable"] and (new or f["bulk"]))),
                "Field is not editable: " + f["label"],
            )
        check(v or not f["required"], f["label"] + " is required.", 422)
        if v:
            validate_value(f, v)
            if f["unique"]:
                table = (
                    "select id::text as ref,details->'values' as vals from asset_components order by asset_id,id"
                    if part
                    else "select split_part(key,'/',3) as ref,data->'values' as vals from asset_store where key like 'hardware/fields/%'"
                )
                check(
                    not sql(
                        db,
                        f"select 1 from ({table}) t where ref<>:ref and lower(vals->>:k)=lower(:v) limit 1",
                        ref=str(ref),
                        k=k,
                        v=v,
                    ).first(),
                    "Duplicate " + f["label"],
                    409,
                )
        if v or k in prior:
            result[k] = v

    return result


def validate_part(p, cfg):
    t = p.get("Component Type", "")
    check(
        t and t in sum(cfg["types"].values(), []),
        "Choose a configured component type.",
        422,
    )
    check(p.get("Component Status") in STATUS, "Select component status.", 422)
    for key, v in p.items():
        if key == "values":
            continue
        check(
            key in FIELDS and isinstance(v, str) and "\x00" not in v,
            "Invalid component field " + key,
            422,
        )
        if not v:
            continue
        if key in ("Component Image", "Supporting Documents"):
            validate_value(
                dict(
                    kind=(
                        "Image Upload"
                        if key == "Component Image"
                        else "Document Upload"
                    ),
                    label=key,
                ),
                v,
            )
            continue
        check(len(v) <= 4000, key + " too long.", 422)
        if key.endswith(" Date"):
            validate_value(dict(kind="Date", label=key), v)
        if key in ("Capacity", "Purchase Cost", "Physical Cores", "Logical Processors"):
            validate_value(
                dict(
                    kind=(
                        "Number"
                        if key in ("Physical Cores", "Logical Processors")
                        else "Decimal"
                    ),
                    minimum="0",
                    label=key,
                ),
                v,
            )
        if key == "MAC Address":
            validate_value(dict(kind=key, label=key), v)
    check(
        not p.get("Capacity") or p.get("Capacity Unit") in cfg["units"],
        "Choose a capacity unit.",
        422,
    )
    for a, b in [
        ("Warranty Start Date", "Warranty End Date"),
        ("Installation Date", "Removal Date"),
    ]:
        check(not p.get(a) or not p.get(b) or p[b] >= p[a], b + " precedes " + a, 422)


def apply(db, user, rid, data, old, excel=False):
    a = data.asset
    h = data.hardware
    if not a or a.mode != "Device":
        check(not h, "Hardware requires an individual device.", 422)
        return
    saas.lock(db, db.info["tenant"])
    cfg = schema(db)
    prior = attributes(db, rid)
    category = a.type
    if old and old.get("type") != category:
        check(
            h and h.get("confirmCategory") == old["type"],
            "Review and confirm the category change.",
            409,
        )
        store(
            db,
            user,
            f"hardware/category/{rid}/{uuid.uuid4()}",
            dict(category=old["type"], asset=old, prior=prior, at=now()),
        )
        ap.event(db, user, rid, "Category changed", old["type"] + " → " + category)
    if (
        data.stage == "Assigned"
        and not a.custodian
        and (not old or old.get("custodian"))
    ):
        check(False, "An assigned asset needs an employee.", 422)
    if h is None:
        if read(db, "hardware/config"):
            extra = validate_fields(
                db,
                user,
                cfg,
                category,
                prior["sub"],
                "",
                {},
                prior["values"],
                dict(a.model_dump(), stage=data.stage, subcategory=prior["sub"]),
                rid,
                not old,
                excel,
            )
            if extra != prior["values"]:
                store(
                    db,
                    user,
                    "hardware/fields/" + str(rid),
                    dict(sub=prior["sub"], values=extra),
                )
                ap.enforce_storage(db)
        return
    guard(db, user, "Create" if not old else "Edit")
    check(
        h.get("version") == cfg["version"],
        "Asset configuration changed. Reload the form.",
        409,
    )
    sub = h.get("sub", "")
    check(isinstance(sub, str), "Choose a subcategory.", 422)
    check(
        not sub or sub in cfg["categories"].get(category, []),
        "Choose a valid subcategory.",
        422,
    )
    base = dict(a.model_dump(), stage=data.stage, subcategory=sub)
    vals = validate_fields(
        db,
        user,
        cfg,
        category,
        sub,
        "",
        h.get("values", {}),
        prior["values"],
        base,
        rid,
        not old,
        excel,
    )
    store(db, user, "hardware/fields/" + str(rid), dict(sub=sub, values=vals))
    oldparts = {r["id"]: r for r in parts(db, rid)}
    incoming = h.get("parts", [])
    check(
        isinstance(incoming, list) and all(isinstance(x, dict) for x in incoming),
        "Invalid component list.",
        422,
    )
    seen = set()
    updates = []
    slots = set()
    for row in incoming:
        check(isinstance(row.get("values", {}), dict), "Invalid component fields.", 422)
        uid = row.get("id")
        check(
            isinstance(uid, str)
            and re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", uid)
            and uid not in seen,
            "Invalid or repeated component ID.",
            422,
        )
        seen.add(uid)
        before = oldparts.get(uid, {})
        check(
            row.get("version", 0) == before.get("version", 0),
            "Component changed. Reload the record.",
            409,
        )
        p = {k: v for k, v in row.items() if k not in ("id", "version", "retired")}
        if before and before["Component Status"] in END:
            check(
                {
                    k: v
                    for k, v in before.items()
                    if k not in ("id", "version", "values")
                }
                == {k: v for k, v in p.items() if k != "values"}
                and all(
                    before.get("values", {}).get(k) == v
                    for k, v in p.get("values", {}).items()
                ),
                "Historical parts cannot be overwritten.",
                409,
            )
            continue
        validate_part(p, cfg)
        t = p["Component Type"]
        group = next(g for g, types in cfg["types"].items() if t in types)
        allowed = cfg["allowed"].get(category)
        check(
            not allowed or t in allowed or t == before.get("Component Type"),
            "Component not allowed for this category.",
            422,
        )
        p["Component Category"] = group
        p["values"] = validate_fields(
            db,
            user,
            cfg,
            category,
            sub,
            t,
            p.get("values", {}),
            before.get("values", {}),
            dict(base, **p),
            uid,
            not before,
            excel,
        )
        status = p["Component Status"]
        if status in PRESENT:
            for name in ("Slot Number", "Bay Number", "Socket Number"):
                if p.get(name):
                    pair = (group, name, p[name].strip().casefold())
                    check(
                        pair not in slots, f"{name} {p[name]} is already occupied.", 409
                    )
                    slots.add(pair)
        if (
            before
            and {k: v for k, v in before.items() if k not in ("id", "version")} == p
        ):
            continue
        check(
            before.get("Component Status") not in END,
            "Historical parts cannot be overwritten.",
            409,
        )
        if before and before.get("Previous Component Reference"):
            check(
                before["Previous Component Reference"]
                == p.get("Previous Component Reference"),
                "Cannot change replacement history.",
                409,
            )
        if status in END and not before:
            check(
                status != "Replaced",
                "Use Replace Component for an installed part.",
                422,
            )
        if status == "Replaced":
            check(
                before
                and any(
                    x.get("Previous Component Reference") == uid
                    and x.get("id") not in oldparts
                    for x in incoming
                ),
                "Use Replace component to link a replacement.",
                422,
            )
        if not before and p.get("Previous Component Reference"):
            prev = p["Previous Component Reference"]
            check(
                prev in oldparts
                and oldparts[prev]["Component Status"] not in END
                and sum(x.get("Previous Component Reference") == prev for x in incoming)
                == 1
                and any(
                    x.get("id") == prev and x.get("Component Status") == "Replaced"
                    for x in incoming
                )
                and p.get("Replacement Date")
                and p.get("Replacement Reason")
                and status == "Installed",
                "A replacement requires a linked old part, date and reason.",
                422,
            )
        updates.append((uid, p, before))
    check(
        oldparts.keys() <= seen,
        "Use Remove to retire a component. Missing records cannot be deleted.",
        409,
    )
    for uid, p, before in updates:
        if before:
            sql(db, "update asset_components set serial_key=null where id=:u", u=uid)
    for uid, p, before in updates:
        ver = before.get("version", 0) + 1
        if before:
            sql(
                db,
                "update asset_components set details=cast(:d as jsonb),version=:v where id=:u",
                u=uid,
                d=json.dumps(p),
                v=ver,
            )
        else:
            try:
                sql(
                    db,
                    "insert into asset_components(id,asset_id,version,details) values(:u,:r,1,cast(:d as jsonb))",
                    u=uid,
                    r=rid,
                    d=json.dumps(p),
                )
            except IntegrityError as exc:
                raise HTTPException(409, "Component ID already registered.") from exc
        set_serial(db, uid, p, cfg)
        event = dict(
            at=now(),
            actor=user.name,
            asset=rid,
            id=uid,
            version=ver,
            previous=before.get("Component Status", ""),
            status=p["Component Status"],
            changes={
                k: [before.get(k, ""), v]
                for k, v in p.items()
                if before.get(k) != v
                and k not in ("Component Image", "Supporting Documents", "values")
            },
        )
        store(db, user, f"hardware/event/{rid}/{uid}/{ver}", event)
        if p.get("Service Ticket Number") and (
            not before
            or p.get("Service Ticket Number") != before.get("Service Ticket Number")
            or status != before.get("Component Status")
        ):
            ap.event(db, user, rid, "Service", " | ".join([tostring(p), status, uid]))
        ap.event(
            db,
            user,
            rid,
            "Component " + p["Component Status"],
            tostring(p) + " · " + uid,
        )
    ap.enforce_storage(db)


def tostring(p):
    return " · ".join(
        filter(
            None,
            [
                p.get(k)
                for k in (
                    "Component Type",
                    "Serial Number",
                    "Service Ticket Number",
                    "Replacement Reason",
                )
            ],
        )
    )


def warranty(p):
    end = p.get("Warranty End Date")
    if not end:
        return p.get("Warranty Status") or "Unknown"
    return "Expired" if end < date.today().isoformat() else "Active"


def totals(items):
    result = dict.fromkeys(
        [
            "Processors",
            "Physical cores",
            "Logical processors",
            "RAM modules",
            "RAM (GB)",
            "HDD quantity",
            "HDD (GB)",
            "SSD quantity",
            "SSD (GB)",
            "NVMe (GB)",
            "Raw storage (GB)",
            "GPUs",
            "GPU memory (GB)",
            "Network cards",
            "Power supplies",
            "Installed components",
            "Under warranty",
            "Out of warranty",
            "Faulty",
        ],
        0,
    )
    for p in items:
        if p["Component Status"] not in PRESENT:
            continue
        t = p["Component Type"]
        g = p["Component Category"]
        gb = float(p.get("Capacity") or 0) * {
            "MB": 1 / 1024,
            "GB": 1,
            "TB": 1024,
            "PB": 1048576,
        }.get(p.get("Capacity Unit"), 0)
        result["Installed components"] += 1
        result["Faulty"] += p["Component Status"] == "Faulty"
        result["Under warranty"] += warranty(p) == "Active"
        result["Out of warranty"] += warranty(p) == "Expired"
        if g == "Processor":
            result["Processors"] += 1
            result["Physical cores"] += int(float(p.get("Physical Cores") or 0))
            result["Logical processors"] += int(float(p.get("Logical Processors") or 0))
        if g == "Memory":
            result["RAM modules"] += 1
            result["RAM (GB)"] += gb
        if g == "Storage":
            result["Raw storage (GB)"] += gb
            if "NVMe" in t:
                result["NVMe (GB)"] += gb
            for kind in ("SSD", "HDD"):
                if kind in t:
                    result[kind + " quantity"] += 1
                    result[kind + " (GB)"] += gb
        if g == "Gpu And Accelerators":
            result["GPUs"] += 1
            result["GPU memory (GB)"] += gb
        if t in (
            "Ethernet NIC",
            "Fiber NIC",
            "InfiniBand Card",
            "Fibre Channel Card",
            "Network Adapter",
        ):
            result["Network cards"] += 1
        if t == "Power Supply Unit":
            result["Power supplies"] += 1
    return result


@app.post("/api/v1/assets/hardware/summary")
def summary(body: dict, user=Depends(current), db=Depends(database)):
    guard(db, user, "Edit")
    cfg = schema(db)
    rows = []
    check(isinstance(body.get("parts", []), list), "Invalid component list.", 422)
    for p in body.get("parts", []):
        check(
            isinstance(p, dict)
            and all(isinstance(v, str) for v in p.values())
            and p.get("Component Status") in STATUS
            and p.get("Component Type") in sum(cfg["types"].values(), []),
            "Invalid component.",
            422,
        )
        t = p.get("Component Type")
        p["Component Category"] = next(
            (g for g, v in cfg["types"].items() if t in v), ""
        )
        for key in ("Capacity", "Physical Cores", "Logical Processors"):
            if p.get(key):
                validate_value(
                    dict(kind="Decimal", label=key, minimum="0"), str(p[key])
                )
        rows.append(p)
    return totals(rows)


def attach(db, user, result, visible):
    caps = result["assetWorkspace"]
    caps["hardware"] = caps["settings"] and all(
        access.allowed(db, user, ap.KIND, x) for x in ("Value", "Notes")
    )
    if not caps["hardware"]:
        return
    cfg = schema(db)
    caps["listingFields"] = {
        f["key"]: f["label"]
        for f in cfg["fields"]
        if f["active"] and f["listing"] and not f["part"] and f["kind"] not in FILES
        and (not f["roles"] or user.role in f["roles"])
    }
    for r in sql(
        db,
        """select r.id,r.asset->>'type' cat,r.asset,r.stage,s.data, r.asset_profile->'facts' facts from records r
          left join asset_store s on s.key='hardware/fields/'||r.id where r.kind='IT assets'""",
    ):
        row = visible.get(r.id)
        if not row or not {"Edit", "Notes", "Value"} <= set(row["actions"]):
            continue
        data = r.data or {}
        sub = data.get("sub", "")
        vals = data.get("values", {})
        definitions = applicable(cfg, r.cat, sub, "", user.role)
        row["hardwareSearch"] = [
            str((r.facts or {}).get(k, ""))
            for k in ("serviceTag", "mac", "managementIP", "hostname")
        ]
        row["hardwareSearch"] += [
            v
            for k, v in vals.items()
            if k in definitions
            and definitions[k]["search"]
            and not v.startswith("data:")
        ]
        criteria = {**(r.asset or {}), "stage": r.stage, "subcategory": sub,
                    **{k: v for k, v in vals.items() if k in definitions}}
        row["hardwareList"] = {
            k: vals[k] for k, f in definitions.items()
            if f["listing"] and k in caps["listingFields"] and vals.get(k)
            and not vals[k].startswith("data:") and resolve(f, criteria)["show"]
        }
        if sub:
            row["inventorySubcategory"] = sub
    for r in sql(
        db,
        "select asset_id,details-'Component Image'-'Supporting Documents'-'values' p,details->'values' vals from asset_components",
    ):
        row = visible.get(r.asset_id)
        if row and "hardwareSearch" in row:
            row["hardwareSearch"].extend(r.p.values())
            kind = r.p["Component Type"]
            if (
                "Export" in row["actions"]
                and r.p["Component Status"] == "Installed"
                and kind in {"Accessory", "Keyboard", "Mouse", "Charger", "Docking Station"}
            ):
                row.setdefault("labelParts", []).append(
                    dict(
                        kind=kind,
                        serial=r.p.get("Serial Number") or r.p.get("OEM Serial Number") or "",
                        connection="",
                    )
                )
            if r.vals:
                defs = applicable(
                    cfg,
                    row["asset"]["type"],
                    attributes(db, r.asset_id)["sub"],
                    r.p["Component Type"],
                    user.role,
                )
                row["hardwareSearch"].extend(
                    v
                    for k, v in r.vals.items()
                    if k in defs and defs[k]["search"] and not v.startswith("data:")
                )
