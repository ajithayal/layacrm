"""Asset reports and versioned workbooks for the existing register."""

import base64
import io
import json
import uuid
import zipfile
from datetime import date, datetime, timedelta

from fastapi import Depends, HTTPException, Response
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from pydantic import ValidationError

from . import hardware as hw, operations, assets, saas, access
from .main import Entry, Employee, app, current, database, log, save_entry
from .tenancy import sql, check

REPORTS = [
    "Complete asset inventory",
    "Category-wise assets",
    "Component inventory",
    "All part serial numbers",
    "Missing serial numbers",
    "Duplicate serial numbers",
    "Component warranty",
    "Warranty expiry",
    "Component replacements",
    "Faulty components",
    "RMA pending",
    "Waiting for parts",
    "Spare parts",
    "Component movements",
    "Hardware configuration",
    "Missing mandatory fields",
    "Custom fields",
    "Asset change history",
    "Component change history",
]
MODES = [
    "Complete asset",
    "Category-wise",
    "Existing assets for bulk update",
    "Component serial numbers",
    "Component bulk update",
    "Assets and components",
    "Component replacements",
]
HEAD = ["Asset ID", "Asset Tag", "Asset Import Reference", "Asset Version"]
ASSET = HEAD + [
    "Asset Name",
    "Category",
    "Subcategory",
    "Status",
    "Condition",
    "Main Serial Number",
    "Manufacturer",
    "Model",
    "Location",
    "Floor",
    "Department",
    "Assigned Employee",
    "CPU",
    "RAM",
    "HDD",
    "SSD",
    "IP Address",
    "MAC Address",
    "OS",
    "Remarks",
]
BASE = dict(
    zip(
        ASSET[8:],
        "condition serial make model location floor department custodian cpu ram hdd ssd ip lan os remarks".split(),
    )
)
PART = (
    HEAD
    + ["Component ID", "Record Version"]
    + [k for k in hw.FIELDS if k not in ("Component Image", "Supporting Documents")]
)
REPLACE = HEAD + [
    "Component ID",
    "Record Version",
    "New Serial Number",
    "Replacement Date",
    "Replacement Reason",
    "Service Ticket Number",
    "Engineer Name",
    "Warranty Replacement",
    "RMA Number",
    "Returned to OEM",
    "Remarks",
    "Warranty Start Date",
    "Warranty End Date",
    "Part Number",
]


def records(db, user, export=False, history=False):
    hw.guard(db, user, "Edit", *(["Export"] if export else []))
    rights = access.effective(db, user)
    owners = {}
    for r in sql(
        db,
        """select r.id,r.asset,r.stage,r.title,r.owner,r.version,r.asset_history,r.notes,r.due,
                    f.data as attributes,
                    a.record is not null as archived from records r left join archived_records a on a.record=r.id
                    left join asset_store f on f.key='hardware/fields/'||r.id
                    where r.kind='IT assets' and r.asset is not null order by r.id""",
    ):
        if r.archived and not history:
            continue
        if r.owner not in owners:
            owners[r.owner] = db.get(Employee, r.owner)
        owner = owners[r.owner]
        if owner and all(
            access.permits(rights, user, assets.KIND, k, owner)
            for k in ["View", "Edit", "Notes", "Value"]
            + (["Export"] if export else [])
            + (["Restore"] if r.archived else [])
        ):
            yield r


def head(r):
    return {
        "Asset ID": str(r.id),
        "Asset Tag": r.asset.get("tag", ""),
        "Asset Version": str(r.version),
    }


def flatten(vals, defs, report=True, export=True):
    return {
        "field." + k: v
        for k, v in vals.items()
        if k in defs
        and (not report or defs[k]["report"])
        and (not export or defs[k]["export"])
        and defs[k]["kind"] not in hw.FILES
        and not v.startswith("data:")
    }


def missing(defs, vals, base):
    return [
        f["label"]
        for k, x in defs.items()
        if (f := hw.resolve(x, {**base, **vals}))["show"]
        and f["required"]
        and not vals.get(k)
    ]


def collect(db, user, index, export=False, mode=None, category="", sub=""):
    cfg = hw.schema(db)
    rows = []
    grouped = {}
    events = {}
    if index not in (0, 1, 13, 16, 17, 18):
        for p in sql(
            db,
            "select asset_id,id,version,details-'Component Image'-'Supporting Documents' as details from asset_components order by id",
        ):
            grouped.setdefault(p.asset_id, []).append(
                dict(p.details, id=str(p.id), version=p.version)
            )
    if index in (13, 18):
        for ev in sql(
            db,
            "select data from asset_store where key like 'hardware/event/%' order by changed desc",
        ).scalars():
            events.setdefault(ev["asset"], []).append(ev)
    for r in records(db, user, export, index in (8, 13, 17, 18)):
        a = r.asset
        if (
            mode is not None
            and a["mode"] != "Device"
            or category
            and a["type"] != category
        ):
            continue
        attr = r.attributes or {"values": {}, "sub": ""}
        if sub and sub != attr["sub"]:
            continue
        defs = hw.applicable(cfg, a["type"], attr["sub"], "", user.role)
        vals = attr["values"]
        items = grouped.get(r.id, [])
        common = {
            **head(r),
            "Entry type": a["mode"],
            "Asset Name": r.title,
            "Category": a["type"],
            "Subcategory": attr["sub"],
            "Status": "Deleted" if r.archived else r.stage,
            "Location": a.get("location", ""),
            "Main Serial Number": a.get("serial", ""),
        }
        if index in (0, 1, 16):
            rows.append(
                {
                    **common,
                    **{k: a.get(v, "") for k, v in BASE.items()},
                    "Quantity": (
                        a.get("quantity", 1)
                        if a["mode"] == "Device"
                        else a.get("live", 0) + a.get("stock", 0)
                    ),
                    **flatten(vals, defs, mode is None, export),
                }
            )
        if index == 14:
            rows.append({**common, **hw.totals(items)})
        if index == 15:
            for name in missing(defs, vals, dict(a, stage=r.stage)):
                rows.append({**common, "Missing": name})
        if index == 17:
            for e in r.asset_history or []:
                rows.append(
                    {
                        **common,
                        **{k: e.get(k, "") for k in ("actor", "at", "action", "note")},
                    }
                )
        if index in (13, 18):
            for ev in events.get(r.id, []):
                if index == 13 and ev["previous"] == ev["status"]:
                    continue
                rows.append(
                    {
                        **common,
                        "Component ID": ev["id"],
                        "When": ev["at"],
                        "Actor": ev["actor"],
                        "From": ev["previous"],
                        "To": ev["status"],
                        "Changes": json.dumps(ev["changes"], ensure_ascii=False),
                    }
                )
        for p in items:
            state = p["Component Status"]
            if state in hw.END and index != 8:
                continue
            t = p["Component Type"]
            pd = hw.applicable(cfg, a["type"], attr["sub"], t, user.role)
            v = p.get("values", {})
            cp = {
                **common,
                "Component ID": p["id"],
                "Record Version": str(p["version"]),
                "Component Type": t,
                "Serial Number": p.get("Serial Number", ""),
            }
            if index == 15:
                for name in missing(pd, v, dict(a, **p)):
                    rows.append({**cp, "Missing": name})
            end = p.get("Warranty End Date", "")
            if not (
                index in (2, 3, 5, 6)
                or index == 4
                and not p.get("Serial Number")
                or index == 7
                and end
                and end <= (date.today() + timedelta(days=30)).isoformat()
                or index == 8
                and p.get("Previous Component Reference")
                or index == 9
                and state == "Faulty"
                or index == 10
                and state == "Under RMA"
                or index == 11
                and state == "Waiting for Part"
                or index == 12
                and state in ("In Stock", "Available Spare")
            ):
                continue
            rows.append(
                {
                    **cp,
                    "Part Number": p.get("Part Number", ""),
                    "Component Status": state,
                    **{k: p[k] for k in hw.FIELDS if k in p and k in PART},
                    "Warranty Status": (
                        hw.warranty(p) if mode is None else p.get("Warranty Status", "")
                    ),
                    **flatten(v, pd, mode is None, export),
                }
            )
    if index == 5:
        from collections import Counter

        counts = Counter(x["Serial Number"].strip().casefold() for x in rows)
        rows = [
            x
            for x in rows
            if x["Serial Number"] and counts[x["Serial Number"].strip().casefold()] > 1
        ]
    if index == 1:
        rows.sort(key=lambda x: x["Category"])
    return rows


def sheet(book, title, cols, rows):
    ws = book.create_sheet(title)
    ws.freeze_panes = "B2"
    ws.append(cols)
    for c in ws[1]:
        c.data_type = "s"
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="18355B")
        ws.column_dimensions[c.column_letter].width = max(19, min(48, len(c.value) + 5))
    for i, row in enumerate(rows, 2):
        for j, k in enumerate(cols, 1):
            c = ws.cell(i, j, row.get(k, ""))
            if isinstance(c.value, str):
                c.data_type = "s"
    ws.auto_filter.ref = ws.dimensions
    return ws


def workbook(book):
    buf = io.BytesIO()
    book.save(buf)
    return Response(
        buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.get("/api/v1/assets/hardware/reports")
def reports(
    index: int = 2,
    export: bool = False,
    excel: bool = False,
    user=Depends(current),
    db=Depends(database),
):
    check(0 <= index < len(REPORTS), "Unknown report.", 422)
    rows = collect(db, user, index, export or excel)
    if excel:
        book = Workbook()
        book.remove(book.active)
        sheet(
            book,
            REPORTS[index],
            list(dict.fromkeys(k for row in rows for k in row)) or HEAD,
            rows,
        )
        return workbook(book)
    return dict(rows=rows, reports=REPORTS, modes=MODES)


@app.get("/api/v1/assets/hardware/template")
def template(
    mode: int = 5,
    category: str = "",
    sub: str = "",
    user=Depends(current),
    db=Depends(database),
):
    hw.guard(db, user, "Edit", "Export")
    cfg = hw.schema(db)
    check(
        0 <= mode < len(MODES) and (mode != 1 or category in cfg["categories"]),
        "Choose a category.",
        422,
    )
    check(
        not sub or sub in cfg["categories"].get(category, []),
        "Unknown subcategory.",
        422,
    )
    defs = [
        f
        for f in cfg["fields"]
        if f["active"]
        and (not f["roles"] or user.role in f["roles"])
        and (
            not category
            or f["category"] in ("", category, hw.ALIASES.get(category, category))
        )
        and (not sub or f["sub"] in ("", sub))
        and f["kind"] not in hw.FILES
    ]

    def columns(part):
        return list(
            dict.fromkeys(
                "field." + f["key"]
                for f in defs
                if bool(f["part"]) == part
                and f["template"]
                and (f["importable"] or f["export"])
            )
        )

    book = Workbook()
    book.remove(book.active)
    if mode in (0, 1, 2, 5):
        cols = ASSET + columns(False)
        if category and category not in ("Laptop", "Desktop", "Server", "NAS"):
            cols = [c for c in cols if c not in ("HDD", "SSD", "RAM", "CPU", "OS")]
        sheet(
            book,
            "Asset Details",
            cols,
            collect(db, user, 0, True, mode, category, sub) if mode == 2 else [],
        )
    opts = cfg["allowed"].get(category) or sum(cfg["types"].values(), [])
    if mode in (0, 1, 3, 4, 5):
        ws = sheet(
            book,
            "Components",
            PART + columns(True),
            collect(db, user, 2, True, mode, category, sub) if mode == 4 else [],
        )
        for key, col, count in [
            ("Component Type", "A", len(opts)),
            ("Component Status", "B", len(hw.STATUS)),
            ("Capacity Unit", "C", len(cfg["units"])),
        ]:
            dv = DataValidation(
                type="list",
                formula1="'Dropdown Values'!$%s$2:$%s$%s" % (col, col, count + 1),
            )
            ws.add_data_validation(dv)
            letter = get_column_letter(PART.index(key) + 1)
            dv.add(f"{letter}2:{letter}1048576")
    if mode in (0, 5, 6):
        rows = collect(db, user, 2, True, mode, category, sub) if mode == 6 else []
        sheet(
            book,
            "Component Replacements",
            REPLACE,
            [{k: r[k] for k in REPLACE[:6] if k in r} for r in rows],
        )
    from itertools import zip_longest

    names = ["Component Type", "Component Status", "Capacity Unit", "Category"]
    sheet(
        book,
        "Dropdown Values",
        names,
        [
            dict(zip(names, x))
            for x in zip_longest(opts, hw.STATUS, cfg["units"], cfg["categories"])
        ],
    )
    sheet(
        book,
        "Field Definitions",
        [
            "key",
            "label",
            "category",
            "sub",
            "part",
            "kind",
            "required",
            "unit",
            "help",
            "importable",
            "bulk",
        ],
        defs,
    )
    sheet(
        book,
        "Custom Fields",
        ["Column", "Label", "Options"],
        [
            {
                "Column": "field." + f["key"],
                "Label": f["label"],
                "Options": " | ".join(f["options"]),
            }
            for f in defs
        ],
    )
    sheet(
        book,
        "Validation Rules",
        ["key", "minimum", "maximum", "rules"],
        [dict(f, rules=json.dumps(f["rules"])) for f in defs],
    )
    sheet(
        book,
        "Instructions",
        ["Instructions"],
        [
            {"Instructions": x}
            for x in [
                "Use an Asset Import Reference to link new devices and components. Keep IDs blank for new items.",
                "For updates keep IDs and versions. Empty cells preserve saved values. Use ISO dates (YYYY-MM-DD).",
                "Add one component per row. Replacement rows require a new serial, date and reason. Do not use formulas.",
                "Custom values go in field.* columns. See Field Definitions. Multi-select values use |.",
            ]
        ],
    )
    sheet(
        book,
        "Sample Data",
        [
            "Asset Import Reference",
            "Component Type",
            "Serial Number",
            "Capacity",
            "Capacity Unit",
        ],
        [
            {
                "Asset Import Reference": "Sample 1",
                "Component Type": "RAM",
                "Serial Number": "Example only",
                "Capacity": 32,
                "Capacity Unit": "GB",
            }
        ],
    )
    sheet(
        book,
        "Template Metadata",
        ["Schema", "Version", "Category", "Subcategory", "Template"],
        [
            {
                "Schema": "Laya Hardware 1",
                "Version": cfg["version"],
                "Category": category,
                "Subcategory": sub,
                "Template": MODES[mode],
            }
        ],
    )
    return workbook(book)


def data_rows(book, name, allowed):
    if name not in book:
        return []
    ws = book[name]
    check(
        (ws.max_row or 0) <= 10001 and (ws.max_column or 0) <= 600,
        "Sheet exceeds 10,000 rows or 600 columns.",
        422,
    )
    rows = iter(ws.rows)
    cols = [str(c.value or "").strip() for c in next(rows)]
    check(
        set(cols) <= set(allowed) and len(set(cols)) == len(cols),
        "Unrecognized or duplicate columns in " + name,
        422,
    )
    out = []
    for i, line in enumerate(rows, 2):
        check(
            all(c.data_type not in ("f", "e") for c in line),
            f"Remove formulas or errors in {name} row {i}.",
            422,
        )
        d = {
            k: str(
                c.value.date()
                if isinstance(c.value, datetime) and not c.value.time()
                else c.value
            ).strip()
            for k, c in zip(cols, line)
            if c.value is not None and str(c.value).strip()
        }
        if d:
            out.append(d)
    return out


def custom(row):
    return {k[6:]: v for k, v in row.items() if k.startswith("field.")}


def parse(encoded, cfg):
    try:
        check(
            isinstance(encoded, str) and len(encoded) <= 16000000,
            "Choose an XLSX file up to 12 MB.",
            422,
        )
        buf = io.BytesIO(base64.b64decode(encoded, validate=True))
        with zipfile.ZipFile(buf) as z:
            check(
                len(z.filelist) < 150
                and sum(x.file_size for x in z.filelist) < 50000000,
                "Workbook too large.",
                422,
            )
        book = load_workbook(buf, read_only=True, keep_links=False)
        meta = data_rows(
            book,
            "Template Metadata",
            ["Schema", "Version", "Category", "Subcategory", "Template"],
        )[0]
        check(
            meta["Schema"] == "Laya Hardware 1"
            and meta["Version"] == str(cfg["version"]),
            "Configuration changed. Download a current template.",
            409,
        )
        extra = [
            "field." + f["key"] for f in cfg["fields"] if f["active"] and f["template"]
        ]
        return (
            meta,
            data_rows(book, "Asset Details", ASSET + extra),
            data_rows(book, "Components", PART + extra),
            data_rows(book, "Component Replacements", REPLACE),
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, "Use an unmodified Laya XLSX template.") from exc


def update_part(row, items, replace=False):
    uid = row.get("Component ID")
    current = next((p for p in items if p["id"] == uid), None)
    if uid or replace:
        check(
            current and row.get("Record Version") == str(current["version"]),
            "Check component ID and record version.",
            409,
        )
    if replace:
        current["Component Status"] = "Replaced"
        current["Removal Date"] = row.get("Replacement Date", "")
        current = {
            k: v
            for k, v in current.items()
            if k
            in (
                "Component Type",
                "Manufacturer",
                "Model",
                "Capacity",
                "Capacity Unit",
                "Slot Number",
                "Bay Number",
                "Socket Number",
                "Port Number",
            )
        }
        current.update(
            {
                "Previous Component Reference": uid,
                "Serial Number": row["New Serial Number"],
            }
        )
    if not uid or replace:
        current = dict(current or {}, id=str(uuid.uuid4()), version=0, values={})
        items.append(current)
    check(
        not current.get("Component Type")
        or row.get("Component Type", current["Component Type"])
        == current["Component Type"],
        "Use replacement to change the type of a registered part.",
        422,
    )
    current.update({k: v for k, v in row.items() if k in hw.FIELDS})
    current.setdefault("Component Status", "Installed")
    current.setdefault("values", {}).update(custom(row))
    return current


@app.post("/api/v1/assets/hardware/import")
def upload(body: dict, user=Depends(current), db=Depends(database)):
    hw.guard(db, user, "Edit")
    saas.lock(db, db.info["tenant"])
    cfg = hw.schema(db)
    meta, aa, pp, rr = parse(body.get("file"), cfg)
    if body.get("inline"):
        items = []
        check(
            pp and not aa and not rr, "Use a component-only sheet for this asset.", 422
        )
        for row in pp:
            check(
                not row.get("Component ID") and not row.get("Asset ID"),
                "Only add new components here.",
                422,
            )
            part = update_part(row, items)
            hw.validate_part(
                {k: v for k, v in part.items() if k not in ("id", "version")}, cfg
            )
        return {"items": items}
    live = {str(r.id): r for r in records(db, user) if r.asset["mode"] == "Device"}
    groups = {}
    seen = set()
    for name, rows in [("asset", aa), ("part", pp), ("replace", rr)]:
        for n, line in enumerate(rows, 2):
            if name == "replace" and not line.get("New Serial Number"):
                continue
            rid = line.get("Asset ID")
            ref = line.get("Asset Import Reference")
            check(
                bool(rid) != bool(ref),
                f"{name} row {n} needs one asset ID or import reference.",
                422,
            )
            key = ("id:" + rid) if rid else ("ref:" + ref)
            if rid:
                check(
                    rid in live and line.get("Asset Version") == str(live[rid].version),
                    "Asset unavailable or changed. Refresh the workbook.",
                    409,
                )
            group = groups.setdefault(key, dict(r=live.get(rid), asset={}, parts=[]))
            if name == "asset":
                check(not group["asset"], "Duplicate asset row.", 409)
                group["asset"] = line
            else:
                if line.get("Component ID"):
                    check(
                        line["Component ID"] not in seen,
                        "Duplicate component update.",
                        409,
                    )
                    seen.add(line["Component ID"])
                group["parts"].append((line, name == "replace"))
    check(groups, "No populated rows to import.", 422)
    import hashlib

    batch = "hardware/batch/" + hashlib.sha256(body["file"].encode()).hexdigest()
    check(not hw.read(db, batch), "This workbook has already been imported.", 409)
    preview = []
    with db.begin_nested() as tx:
        for key, g in groups.items():
            row, r = g["asset"], g["r"]
            prior = r.asset if r else {}
            cat = row.get("Category") or prior.get("type") or meta.get("Category")
            check(cat and (row or r), key + " needs a parent asset and category.", 422)
            h = (
                hw.detail(db, user, r.id, prior["type"])
                if r
                else dict(parts=[], values={}, version=cfg["version"])
            )
            oldsub = h.get("sub", "")
            h["sub"] = row.get(
                "Subcategory", oldsub if r else meta.get("Subcategory", "")
            )
            check(
                not meta.get("Category") or cat == meta["Category"],
                "Category differs from template.",
                422,
            )
            check(
                not meta.get("Subcategory") or h["sub"] == meta["Subcategory"],
                "Subcategory differs from template.",
                422,
            )
            if r and (cat != prior["type"] or h["sub"] != oldsub):
                h["confirmCategory"] = prior["type"]
            h["values"].update(custom(row))
            for line, replace in g["parts"]:
                p = update_part(line, h["parts"], replace)
                allowed = hw.applicable(
                    cfg, cat, h["sub"], p.get("Component Type", ""), user.role
                )
                check(
                    all(k in allowed for k in custom(line)),
                    "Inapplicable component field.",
                    422,
                )
            check(
                set(custom(row))
                <= hw.applicable(cfg, cat, h["sub"], "", user.role).keys(),
                "Inapplicable asset field.",
                422,
            )
            tag = (
                row.get("Asset Tag")
                or prior.get("tag")
                or "AST-"
                + uuid.uuid5(uuid.NAMESPACE_URL, db.info["tenant"] + batch + key)
                .hex[:12]
                .upper()
            )
            a = {
                **prior,
                "tag": tag,
                "type": cat,
                "group": assets.fixed_group(db)
                or prior.get("group")
                or db.info["company"]["profile"]["display"],
                **{v: row[k] for k, v in BASE.items() if k in row},
            }
            if (
                r
                and cat == prior["type"]
                and h["sub"] == oldsub
                and a == prior
                and row.get("Asset Name", r.title) == r.title
                and row.get("Status", r.stage) == r.stage
            ):
                existing = hw.detail(db, user, r.id, cat)
                if (
                    h["values"] == existing["values"]
                    and h["parts"] == existing["parts"]
                ):
                    continue
            try:
                entry = Entry(
                    kind=assets.KIND,
                    title=row.get("Asset Name") or (r.title if r else tag),
                    stage=row.get("Status") or (r.stage if r else "In stock"),
                    owner=r.owner if r else user.id,
                    asset=a,
                    hardware=h,
                    version=r.version if r else 0,
                    due=r.due if r and r.due else None,
                )
                result = save_entry(entry, r.id if r else None, user, db, excel=True)
            except ValidationError as exc:
                raise HTTPException(
                    422, key + " contains invalid asset fields."
                ) from exc
            except HTTPException as exc:
                raise HTTPException(
                    exc.status_code, key + " · " + str(exc.detail)
                ) from exc
            preview.append(
                dict(
                    asset=key,
                    tag=tag,
                    operation="Update" if r else "Create",
                    category=cat,
                    previous=prior.get("type", ""),
                    components=len(g["parts"]),
                )
            )
        check(preview, "No changed rows.", 422)
        if body.get("confirm") is not True:
            tx.rollback()
    if body.get("confirm") is True:
        hw.store(db, user, batch, dict(rows=preview, at=hw.now(), actor=user.name))
        log(db, user, f"Imported hardware workbook for {len(preview)} assets")
        db.commit()
    return {"rows": preview}
