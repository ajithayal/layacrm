"""Asset workspace capabilities and tenant-scoped operational evidence."""

from datetime import date
from ipaddress import IPv4Interface

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

KIND = "IT assets"
STATES = {
    "reservation": ("Reserved", "Released"),
    "repair": (
        "Open",
        "Dispatched",
        "Vendor pending",
        "Returned",
        "Inspection",
        "Completed",
    ),
    "rental": ("Rental", "Standby", "Issued", "Returned"),
    "audit": ("Planned", "Verified", "Discrepancy", "Reconciled"),
    "maintenance": ("Scheduled", "In progress", "Completed"),
    "link": ("Connected", "Disconnected"),
    "floor": ("Placed", "Removed"),
    "rack": ("Mounted", "Removed"),
    "ip": ("Allocated", "Released"),
    "discovery": ("Unverified", "Verified", "Rejected"),
    "monitoring": ("Healthy", "Warning", "Offline"),
    "dependency": ("Depends on", "Removed"),
    "backup": ("Saved",),
    "article": ("Draft", "Published", "Withdrawn"),
    "integration": ("Configured", "Checked", "Disabled"),
}
LINKS = {"link", "dependency"}


class Entry(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    kind: str = Field(max_length=30)
    state: str = Field(max_length=40)
    version: int = Field(ge=0)
    description: str = Field(min_length=1, max_length=1500)
    due: date | None = None
    peer: int | None = Field(default=None, gt=0)
    x: int | None = Field(default=None, ge=0, le=100)
    y: int | None = Field(default=None, ge=0, le=100)
    unit: int | None = Field(default=None, ge=1, le=52)
    vlan: int | None = Field(default=None, ge=1, le=4094)
    address: str = Field(default="", max_length=24)
    snapshot: str = Field(default="", max_length=65536)


def capabilities(db, user, actions):
    from . import mobile, asset_profiles

    actions = set(actions)
    manage = user.role in ("MD", asset_profiles.ADMIN)
    writable = manage and {"Edit", "Notes", "View"} <= actions
    return dict(
        issue=manage and mobile.allowed(db) and {"Assign", "Edit", "View"} <= actions,
        approve=mobile.allowed(db) and "Approve" in actions,
        settings=manage and "Edit" in actions,
        servers=writable and "Value" in actions,
        work=STATES if writable else {},
        notes="Notes" in actions,
    )


def attach(db, user, result, visible):
    from .tenancy import sql

    if KIND not in result["stages"] or result["employeePortalOnly"]:
        return
    caps = capabilities(db, user, result["permissions"][KIND])
    from .assets import fixed_group
    caps["fixedGroup"] = fixed_group(db)
    result["assetWorkspace"] = caps
    from . import asset_profiles, hardware
    hardware.attach(db,user,result,visible)
    caps["columns"] = (hardware.read(db, f"inventory/columns/{user.id}") or {}).get("keys", [])
    requested = set(caps["columns"])
    custom = set()
    if caps["notes"]:
        settings = hardware.read(db, "settings") or {}
        custom.update("custom:" + name for names in settings.get("fields", {}).values()
                      for name in names if not hardware.credential_field(name, ""))
    # Never use client-supplied column names to project arbitrary profile data.
    attributes = set(
        "subcategory description raid power interface sensor dpi battery layout keys "
        "screen resolution refresh ports technology speed cartridge duplex poe managed "
        "wan wifi throughput firmware subscription bays capacity runtime voltage lens "
        "night storage frequency rackUnits dimensions material specification warrantyType "
        "provider amcStart support siteBranch assignedDate manager tags".split()
    )
    staff_ids = {str(person["id"]) for person in result["staff"]}
    for rid, warranty, amc, building, rack, purchased, start, employee, facts in sql(
        db,
        """
        select id,asset_profile#>>'{facts,warrantyEnd}',asset_profile#>>'{facts,amcEnd}',
        asset_profile#>>'{facts,building}',asset_profile#>>'{facts,rack}',
        asset_profile#>>'{facts,purchaseDate}',asset_profile#>>'{facts,warrantyStart}',
        asset_profile#>>'{facts,employeeId}',asset_profile->'facts'
        from records where kind='IT assets' and asset_profile is not null""",
    ):
        if rid in visible:
            visible[rid]["coverage"] = dict(
                warranty=warranty, amc=amc, building=building, rack=rack,
                warrantyStart=start,
                purchaseDate=purchased if "Value" in visible[rid]["actions"] else None,
                employeeId=employee if employee in staff_ids else None,
            )
            row = visible[rid]
            allowed = attributes
            if "Value" in row["actions"]:
                allowed = allowed | asset_profiles.FINANCE
            if "Notes" in row["actions"]:
                names = {k for k in (facts or {}) if k.startswith("custom:")
                         and not hardware.credential_field(k, "")}
                custom.update(names)
                allowed = allowed | names
            row["inventoryFacts"] = {
                k: v for k, v in (facts or {}).items() if k in allowed and k in requested
                and isinstance(v, str) and not v.startswith("data:")
            }
    caps["customColumns"] = sorted(custom, key=str.casefold)
    for rid, state in sql(
        db,
        """select distinct on (data->>'rid') (data->>'rid')::int, data->>'state'
                   from asset_store where key like 'work/%/reservation/%' order by data->>'rid',(data->>'version')::int desc""",
    ):
        if rid in visible and visible[rid]["kind"] == KIND:
            visible[rid]["reserved"] = state == "Reserved"
    if caps["notes"]:
        # Only the latest timeline items. Full notes remain on the scoped detail endpoint.
        for rid, events in sql(
            db,
            """
           select id,jsonb_path_query_array(asset_history,'$[last - 49 to last]')
           from records where kind='IT assets' and jsonb_array_length(asset_history)>0""",
        ):
            if rid in visible and "Notes" in visible[rid]["actions"]:
                visible[rid]["recentEvents"] = [
                    dict(
                        action=e["action"],
                        actor=e["actor"],
                        at=e["at"],
                        operation=(
                            e.get("note", "")
                            if caps["work"] and e["action"] == "Asset operation"
                            else ""
                        ),
                    )
                    for e in events
                ]
    if not caps["work"]:
        return
    permitted = {
        rid
        for rid, r in visible.items()
        if r["kind"] == KIND and {"View", "Notes", "Edit"} <= set(r["actions"])
    }
    for row, at in sql(
        db,
        """select data-'sealed',changed from asset_store
                            where key like 'work/%' order by changed desc,(data->>'version')::int desc""",
    ):
        if row["rid"] not in permitted or (
            row.get("peer") and row["peer"] not in permitted
        ):
            continue
        visible[row["rid"]].setdefault("work", []).append(dict(**row, at=at))


def reserved(db, rid):
    return (
        db.scalar(
            text("""select data->>'state' from asset_store
        where key like :prefix order by (data->>'version')::int desc limit 1"""),
            {"prefix": f"work/{rid}/reservation/%"},
        )
        == "Reserved"
    )


def save(db, user, rid, entry, device, put):
    from . import access, asset_profiles, delivery, enterprise, saas
    from .tenancy import check, sql
    from .main import log
    from uuid import uuid4

    check(db.info.get("tenant"))
    rights = access.summary(access.effective(db, user)).get(KIND, [])
    check(capabilities(db, user, rights)["work"])
    kind = entry.kind
    check(
        kind in STATES and entry.state in STATES[kind], "Unknown asset operation.", 422
    )
    saas.lock(db, db.info["tenant"])
    record, owner = device(db, user, rid, "Edit", "Notes")
    enterprise.guard_edit(db, record)
    mode = sql(db, "select asset->>'mode' from records where id=:r", r=rid).scalar()
    check(mode in (None, "Device"), "Choose an individual device.", 422)
    check(
        (kind in LINKS) == bool(entry.peer) and entry.peer != rid,
        "Choose a different linked device.",
        422,
    )
    if entry.peer:
        device(db, user, entry.peer, "Edit", "Notes")
        peer_mode = sql(
            db, "select asset->>'mode' from records where id=:r", r=entry.peer
        ).scalar()
        check(peer_mode in (None, "Device"), "Choose an individual linked device.", 422)
    allowed = {
        "floor": {"x", "y"},
        "rack": {"unit"},
        "ip": {"address", "vlan"},
        "backup": {"snapshot"},
    }
    check(
        not (
            (entry.model_fields_set & {"x", "y", "unit", "address", "vlan", "snapshot"})
            - allowed.get(kind, set())
        ),
        "Unsupported field for this operation.",
        422,
    )
    if kind == "reservation":
        from .handover import reservation
        before=reservation(db,rid)
        check(not (before.get("request") and before["state"]=="Reserved"),"Release this reservation from Issue & Return.",409)
        check(
            record.stage == "In stock"
            and access.allowed(db, user, KIND, "Assign", owner),
            "In-stock item with assignment permission required.",
        )
        check(
            reserved(db, rid) != (entry.state == "Reserved"),
            "Reservation changed. Refresh first.",
            409,
        )
    if kind == "floor":
        check(
            entry.x is not None and entry.y is not None, "Enter both coordinates.", 422
        )
    if kind == "rack":
        check(entry.unit, "Rack unit is required.", 422)
    if kind == "ip":
        check("/" in entry.address, "Enter the IPv4 prefix.", 422)
        try:
            entry.address = str(IPv4Interface(entry.address))
        except ValueError:
            check(False, "Enter an IPv4 address with its prefix.", 422)
        if entry.state == "Allocated":
            duplicate = sql(
                db,
                """with latest as (
              select distinct on (data->>'rid') data from asset_store where key like 'work/%/ip/%'
              order by data->>'rid',(data->>'version')::int desc)
              select 1 from latest where data->>'state'='Allocated' and data->>'rid'<>:r and
              split_part(data->>'address','/',1)=:ip limit 1""",
                r=str(rid),
                ip=entry.address.split("/")[0],
            ).first()
            check(not duplicate, "IP address already allocated.", 409)
    prefix = f"work/{rid}/{kind}/"
    last = (
        sql(
            db,
            """select (data->>'version')::int from asset_store
        where key like :prefix order by (data->>'version')::int desc limit 1""",
            prefix=prefix + "%",
        ).scalar()
        or 0
    )
    check(last == entry.version, "Another user saved a change. Refresh first.", 409)
    if kind == "ip" and entry.state == "Released":
        current = sql(
            db,
            """select data from asset_store where key like :prefix
              order by (data->>'version')::int desc limit 1""",
            prefix=prefix + "%",
        ).scalar()
        check(
            current
            and current["state"] == "Allocated"
            and current["address"] == entry.address,
            "Choose the current IP allocation to release.",
            409,
        )
    value = entry.model_dump(
        mode="json", exclude={"snapshot", "version"}, exclude_none=True
    )
    check(
        (kind == "backup") == bool(entry.snapshot),
        "A configuration snapshot is required only for backups.",
        422,
    )
    if kind == "backup":
        value["sealed"] = delivery.seal(entry.snapshot)
    key = str(uuid4())
    value.update(rid=rid, id=key, version=last + 1)
    put(db, user, prefix + key, value)
    asset_profiles.event(db, user, rid, "Asset operation", kind + " · " + entry.state)
    asset_profiles.enforce_storage(db)
    log(db, user, f"Asset {kind} #{rid} revision {last+1}")
    db.commit()
    return {"id": key}
