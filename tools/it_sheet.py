"""Strict, offline parser for the LAYA laptop/desktop register. Never serialize raw rows."""

import csv
import io
import re
from collections import Counter, defaultdict
from pathlib import Path

HEADER = (
    "New Asset id|Si. No|Asset ID|Asset Serial No.|Type|Status|Asset Condition|"
    "User Name|Work Location|Floor|Department|Division|Make|Model|Mouse (Wireless / Wired)|"
    "OS|LAN Mac Address|WLAN Mac Address|Remarks|CPU|HDD / GC|SSD|RAM|Bag|Comments (Hari)|"
    "User Acc|Password|Secret|Admin Acc|Password|Previously used by||"
).split("|")
# Explicit allow-list, never parse arbitrary columns into notes, metadata or a report.
FIELDS = dict(
    enumerate(
        (
            "originalTag row legacy serial type status condition custodian location "
            "floor department division make model mouse os lan wlan remarks cpu hdd "
            "ssd ram bag comments userAccount"
        ).split()
    )
)
FIELDS.update({28: "adminAccount", 30: "previous"})
TYPES = {
    "Laptop": ("Laptop", "LAYA"),
    "Laptop (REN)": ("Laptop", "Rentals"),
    "Desktop": ("Desktop", "LAYA"),
    "Desktop (Mini)": ("Desktop", "LAYA"),
}
DEPARTMENTS = {
    "MGMT": "Management",
    "SUPPORT": "Support",
    "SALES": "Sales",
    "HRD": "HR",
    "ACCOUNTS": "Accounts",
    "STORES": "Store",
    "TENDER": "Tender",
    "PURCHASE": "Purchase",
    "OT SEC": "OT SEC",
    "SECURITY": "Security",
}
PLACES = {
    "CHENNAI": "chennai",
    "DELHI": "Delhi",
    "COIMBATORE": "Coimbatore",
    "BANGLORE": "Bangalore",
}
MAC = re.compile(r"(?:[0-9A-F]{2}:){5}[0-9A-F]{2}")
HISTORIC = {"SCRAP", "SOLD"}


def clean(value):
    value = " ".join(value.split())
    return "" if value.upper() in ("NA", "N/A") else value


def person(s):
    name = s["custodian"]
    if not s["status"].startswith("LIVE"):
        return ""
    if re.search(
        r"\b(stock|sold|scrap|spare|store|custodian|testing|test)\b|_TEST", name, re.I
    ):
        return ""
    name = re.sub(r" \(CCTV(?: Monitoring)?\)$", "", name, flags=re.I)
    if (
        s["department"] not in DEPARTMENTS
        or s["location"] not in PLACES
        or name.upper() in DEPARTMENTS
        or name.upper() in PLACES
        or not re.fullmatch("[A-Za-z]+(?: [A-Za-z]+)*", name)
    ):
        return ""
    return name


def parts(s):
    value = s["mouse"]
    result = []
    if value and not value.upper().startswith(("NO", "NOT REQUIRED")):
        for block in re.split(r"\s+&\s+(?=WIRED|Wireless)", value, flags=re.I):
            pair = re.search(r"keyboard|K\s*[/&]\s*M", block, re.I)
            serials = re.findall(r"\((?:S/N:\s*)?([A-Z0-9-]{6,})\)", block)
            link = (
                "Wireless"
                if re.search("wire[sl]+ess", block, re.I)
                else "Wired" if re.search("wired", block, re.I) else ""
            )
            for kind in (["Keyboard", "Mouse"] if pair else ["Mouse"]):
                result.append(
                    dict(
                        kind=kind,
                        connection=link,
                        serial=serials.pop(0) if serials else "",
                    )
                )
    if s["bag"] and not s["bag"].upper().startswith("NO"):
        result.append(dict(kind="Bag", connection="", serial=""))
    return result


def analyze(path: Path):
    raw = path.read_bytes()
    try:
        body = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        body = raw.decode("cp1252")
    rows = csv.reader(io.StringIO(body, newline=""), strict=True)
    if [v.strip() for v in next(rows)] != HEADER:
        raise ValueError("Unexpected sheet layout. No data processed.")
    issues, devices = [], []
    tally = Counter(headers=1)
    ids = defaultdict(list)
    macs = defaultdict(list)
    peripheral = defaultdict(list)
    for i, cells in enumerate(rows, 2):
        if len(cells) != len(HEADER):
            raise ValueError(f"Unexpected column count on row {i}")
        if not any(x.strip() for x in cells):
            tally["blank"] += 1
            continue
        if cells[1].strip() == "Si. No" and cells[4].strip() == "Type":
            tally["headers"] += 1
            continue
        if cells[4].strip() == "NA":
            # Personal devices use a different layout, with name in column G.
            tally["personal"] += 1
            issues.append(
                [
                    i,
                    "Personal laptop without company ID or serial. No account or device created.",
                ]
            )
            continue
        if not any(v.strip() for v in cells[:13]):
            tally["extra"] += 1
            issues.append(
                [i, "Unlinked accessory information. Confirm parent before allocation."]
            )
            continue
        s = {k: clean(cells[j]) for j, k in FIELDS.items()}
        if any(
            re.search(r"password|secret|passcode|(?:^|\W)pwd\b", v, re.I)
            for v in s.values()
        ):
            raise ValueError(f"Review sensitive text in an allowed field on row {i}")
        if any(x.strip() for x in cells[31:]):
            issues.append([i, "Unlabelled trailing cell excluded. Review original."])
        category = s["type"]
        if category not in TYPES or not (s["legacy"] and s["serial"] and s["make"]):
            raise ValueError(f"Invalid equipment identity on row {i}")
        tally[category] += 1
        match = re.fullmatch(
            r"(STOCK_FAULT|LIVE|STOCK|SCRAP|SOLD)(?: \(([^()]+)\))?", s["status"]
        )
        if not match:
            raise ValueError(f"Unknown status on row {i}")
        status, fault = match.groups()
        stage = {
            "LIVE": "Assigned",
            "STOCK": "Stock fault" if fault else "In stock",
            "STOCK_FAULT": "Stock fault",
            "SCRAP": "Retired",
            "SOLD": "Retired",
        }[status]
        tally[status if status in HISTORIC else stage] += 1
        serial = s["serial"]
        if serial.startswith("IN: ") and "/OUT: " in serial:
            serial = serial.split("/OUT: ")[0][4:].strip()
            issues.append(
                [i, "Inbound serial selected. Outbound serial preserved in history."]
            )
        elif "/" in serial:
            serial = ""
            issues.append(
                [
                    i,
                    "Two possible serials. Both retained for review, current serial unset.",
                ]
            )
        source_tag = s["originalTag"]
        tag = source_tag or s["legacy"]
        if not source_tag:
            issues.append([i, "New tag missing. Using unique legacy tag."])
        if not s["model"]:
            issues.append(
                [i, "Model missing. Manufacturer and category used for name."]
            )
        if s["location"] not in PLACES and status not in HISTORIC:
            issues.append([i, "Unverified location."])
        if status not in HISTORIC and not s["custodian"]:
            issues.append([i, "Missing employee or custodian."])
        who = person(s)
        if stage == "Assigned" and not who:
            issues.append(
                [
                    i,
                    "Test or unclear holder. No personal assignment pending confirmation.",
                ]
            )
        for field in ("originalTag", "legacy", "serial"):
            if s[field]:
                ids[field, s[field].upper()].append(i)
        kind, group = TYPES[category]
        unit = dict(
            tag=tag,
            serial=serial,
            group=group,
            type=kind,
            issue=fault or (s["condition"] if status == "STOCK_FAULT" else ""),
            **{
                key: s[key]
                for key in (
                    "condition custodian location floor department division "
                    "make model mouse os remarks cpu hdd ssd ram bag comments"
                ).split()
            },
        )
        for field in ("lan", "wlan"):
            unit[field] = []
            if not s[field]:
                continue
            for addr in re.split(r"\s*[|&]\s*", s[field].upper().replace("-", ":")):
                if MAC.fullmatch(addr):
                    macs[addr].append((i, field))
                    unit[field].append(addr)
                else:
                    issues.append([i, f"Invalid {field} address held for review."])
        if stage == "Retired":
            unit["custodian"] = ""
        items = parts(s)
        for item in items:
            if item["serial"]:
                peripheral[item["serial"]].append(i)
        devices.append(
            dict(index=i, source=s, stage=stage, asset=unit, parts=items, employee=who)
        )
    duplicates = Counter()
    for (field, key), refs in ids.items():
        if len(refs) > 1:
            duplicates[field] += 1
            if field == "serial":
                raise ValueError(f"Duplicate serial across rows {refs}")
            issues.append(
                [
                    refs[-1],
                    f"Reused {field} on rows {refs}. Match by distinct physical serial.",
                ]
            )
    for refs in macs.values():
        if len(refs) > 1:
            duplicates["mac"] += 1
            issues.append(
                [refs[-1][0], f"Conflicting MAC on {refs}. Held out of network fields."]
            )
    for refs in peripheral.values():
        if len(refs) > 1:
            duplicates["accessory"] += 1
            issues.append(
                [
                    refs[-1],
                    f"Accessory serial repeated on rows {refs}. Both links held.",
                ]
            )
    for d in devices:
        a = d["asset"]
        if d["stage"] == "Retired" and len(ids["originalTag", a["tag"].upper()]) > 1:
            a["tag"] = d["source"]["status"] + "-" + a["serial"]
        d["parts"] = [p for p in d["parts"] if len(peripheral[p["serial"]]) < 2]
        if any(d["index"] in refs and len(refs) > 1 for refs in peripheral.values()):
            a["mouse"] = ""
        for key in ("lan", "wlan"):
            a[key] = " | ".join(v for v in a[key] if len(macs[v]) == 1)
    if len({d["asset"]["tag"].upper() for d in devices}) != len(devices):
        raise ValueError("Unresolved duplicate primary tags")
    return devices, dict(
        rows=sum(tally[k] for k in ["headers", "blank", "extra", "personal"])
        + len(devices),
        counts=dict(tally),
        duplicates=dict(duplicates),
        review=sorted(issues),
    )
