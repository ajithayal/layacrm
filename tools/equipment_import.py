"""Local Laya equipment register loader. Preview by default. Replays verify, never overwrite."""

import argparse
import hashlib
import json
import os
from collections import Counter, defaultdict
from pathlib import Path
import secrets
import uuid

from .it_sheet import analyze, PLACES, DEPARTMENTS

OUT = Path(".local/equipment-import")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def write(name, value):
    (OUT / name).write_text(
        json.dumps(value, indent=2, ensure_ascii=False), encoding="utf-8"
    )


def vault(codes):
    """Protect each code for the current Windows user before the DB can commit."""
    from .equipment_activation import protect

    secured = {alias: protect(value) for alias, value in codes.items()}
    require(
        all(protect(secured[k], True) == v for k, v in codes.items()),
        "Windows protection failed.",
    )
    with (OUT / "activation.dpapi").open("x", encoding="ascii") as f:
        json.dump(secured, f)


def authorize(db, tid, current):
    from backend import saas
    from backend.tenancy import sql

    if current["seats"] == 95:
        return
    require(
        current["seats"] == 29
        and current["plan"] == "LAYATECH_TRIAL"
        and current["kind"] == "Trial",
        "Unexpected license. Check authorization.",
    )
    cfg = sql(
        db,
        "select config from laya_control.plans where code=:p for update",
        p=current["plan"],
    ).scalar_one()
    require(
        cfg["seats"] == 29
        and sql(
            db,
            "select count(*) from laya_control.licenses where plan=:p",
            p=current["plan"],
        ).scalar_one()
        == 1,
        "Plan in use elsewhere or changed.",
    )
    sql(
        db,
        "update laya_control.plans set config=cast(:v as jsonb) where code=:p",
        v=json.dumps(dict(cfg, seats=95)),
        p=current["plan"],
    )
    terms = saas.terms(
        db,
        saas.Terms(
            **{
                k: current[k]
                for k in (
                    "plan",
                    "kind",
                    "starts",
                    "ends",
                    "branches",
                    "storage",
                    "modules",
                    "renew",
                    "remarks",
                )
            },
            seats=95,
        ),
    )
    require(
        json.loads(terms["restrictions"]) == current["restrictions"],
        "Restrictions changed.",
    )
    sql(
        db,
        "update laya_control.licenses set seats=95,version=version+1,updated=now() where tenant=:tid",
        tid=tid,
    )
    saas.event(
        db,
        "License seats updated",
        tid,
        current["id"],
        "Local approval for 95 seats, all other terms retained",
    )


def provision(db, devices, confirmed_admin):
    from backend import access, enterprise, saas
    from backend.main import Employee, Registration, register
    from backend.tenancy import sql

    profile = db.query(access.Profile).filter_by(code="LAYA_EMPLOYEE").one()
    cfg = profile.config
    require(
        cfg["active"]
        and cfg["name"] == "Employee"
        and cfg["scope"] == 0
        and set(cfg["matrix"]) <= {"Tasks", "Leave requests", "Expenses"},
        "Review Employee profile before provisioning.",
    )
    aliases = {
        a.lower()
        for a, in sql(
            db, "select login_alias from employees where login_alias is not null"
        )
    }
    names = defaultdict(list)
    for p in db.query(Employee):
        names[p.name.casefold()].append(p)
    codes = {}
    people = {}
    for d in devices:
        name = d["employee"]
        if not name or name in people:
            continue
        s = d["source"]
        if name.casefold() == confirmed_admin.name.casefold():
            require(
                names[name.casefold()] == [confirmed_admin],
                "Ambiguous CRM administrator.",
            )
            people[name] = confirmed_admin
            continue
        require(
            not names[name.casefold()],
            f"Additional identity awaiting review at row {d['index']}",
        )
        alias = name.lower().replace(" ", ".")
        require(
            alias not in aliases, "Username collision. Verify employee number first."
        )
        branch = PLACES[s["location"]]
        department = DEPARTMENTS[s["department"]]
        team = s["division"] or "General"
        if department not in access.department_names(db):
            db.add(access.Department(name=department))
            db.flush()
        saas.quota(db, branch, employee=True)
        sql(
            db,
            """insert into org_units(branch,department,team)
            select :b,:d,:g where not exists(select 1 from org_units where
            lower(branch)=lower(:b) and lower(department)=lower(:d) and lower(team)=lower(:g))""",
            b=branch,
            d=department,
            g=team,
        )
        codes[alias] = secrets.token_urlsafe(24)
        person = register(
            db,
            Registration(
                email=alias + "@example.invalid",
                password=codes[alias],
                name=name,
                department=department,
                branch=branch,
                team=team,
                role="Team Member",
            ),
        )
        sql(
            db,
            "update employees set login_alias=:a where id=:id",
            a=alias,
            id=person.id,
        )
        db.add(enterprise.Membership(employee=person.id, active=True))
        db.add(
            access.Binding(employee=person.id, version=1, grants=[{"id": profile.id}])
        )
        sql(
            db,
            """insert into mobile_grants(employee,state,features,shift)
            select :uid,'Active',features,shift from mobile_grants where employee=(
                select id from employees where login_alias='employee') and state='Active' returning employee""",
            uid=person.id,
        ).scalar_one()
        aliases.add(alias)
        people[name] = person
    db.flush()
    return people, codes


def classify(db, devices):
    from backend.tenancy import sql

    rows = sql(
        db,
        """select id,version,asset,stage,asset_key,asset_profile,asset_history,
               exists(select 1 from archived_records where record=records.id) archived
               from records where kind='IT assets' for update""",
    ).all()
    by_tag = {r.asset["tag"].upper(): r for r in rows if r.asset and r.asset.get("tag")}
    by_serial = {
        r.asset["serial"].upper(): r for r in rows if r.asset and r.asset.get("serial")
    }
    matched = {}
    for d in devices:
        a = d["asset"]
        existing = by_serial.get(a["serial"].upper())
        tag = by_tag.get(a["tag"].upper())
        require(not tag or tag == existing, f"Tag already registered, row {d['index']}")
        if d["stage"] != "Retired":
            legacy = by_tag.get(d["source"]["legacy"].upper())
            require(
                not legacy or legacy == existing,
                f"Conflicting legacy registration, row {d['index']}",
            )
        if existing:
            require(
                not existing.archived
                and existing.asset["tag"] == d["source"]["legacy"]
                and existing.stage == d["stage"]
                and existing.asset_key
                and existing.version == 2
                and not existing.asset_profile
                and [e["action"] for e in existing.asset_history or []]
                == ["QR registered"],
                f"Protected asset or newer edits found, row {d['index']}",
            )
            matched[d["index"]] = existing
    require(
        set(matched) == {2, 3, 4}, "Baseline has changed. Review registration matches."
    )
    return matched, rows


def save_device(db, actor, d, person, old, fingerprint, review):
    from backend import assets, asset_profiles, enterprise
    from backend.main import Record, log, now
    from backend.tenancy import sql

    a, s = d["asset"].copy(), d["source"]
    if person:
        a["custodian"] = person.name
    facts = {"siteBranch": PLACES.get(a["location"], a["location"])}
    if s["type"] == "Desktop (Mini)":
        facts["subcategory"] = "Mini PC"
    if person:
        facts["employeeId"] = str(person.id)
    if old:
        row = db.get(Record, old.id)
        enterprise.guard_edit(db, row)
        row.version += 1
        # Fill blanks only on the three original registrations. Keep differing operator data.
        conflicts = []
        for k, v in old.asset.items():
            if k == "tag" or not v:
                continue
            if a.get(k) and str(v).casefold() != str(a[k]).casefold():
                conflicts.append(k)
            a[k] = v
        if conflicts:
            review.append(
                [
                    d["index"],
                    "Existing values preserved. Compare source " + ", ".join(conflicts),
                ]
            )
    else:
        title = " ".join(x for x in [a["make"], a["model"] or a["type"]] if x)
        row = Record(
            kind=assets.KIND,
            owner=actor.id,
            title=title,
            stage=d["stage"],
            created=now(),
        )
        db.add(row)
    db.flush()
    assets.persist(db, row.id, assets.Asset(**a), row.stage)
    sql(
        db,
        """update records set asset_key=coalesce(asset_key,:key),
        asset_profile=cast(:profile as jsonb) where id=:id""",
        key=uuid.uuid4(),
        id=row.id,
        profile=json.dumps(dict(facts=facts, files=[])),
    )
    source = dict(
        legacy=s["legacy"],
        originalTag=s["originalTag"],
        row=s["row"],
        index=d["index"],
        status=s["status"],
        ownership="Rental" if a["group"] == "Rentals" else "Company",
        sourceSerial=s["serial"],
        sourceHolder=s["custodian"],
        previous=s["previous"],
        userAccount=s["userAccount"],
        adminAccount=s["adminAccount"],
        parts=d["parts"],
        mouse=a["mouse"],
        bag=a["bag"],
        batch=fingerprint,
        original={
            k: v
            for k, v in s.items()
            if v
            and v != a.get(k)
            and k
            in (
                "mouse",
                "bag",
                "lan",
                "wlan",
                "remarks",
                "comments",
                "department",
                "division",
                "location",
                "floor",
            )
        },
    )
    sql(
        db,
        "insert into asset_store(key,actor,data) values(:key,:actor,cast(:v as jsonb))",
        key=f"equipment/{row.id}",
        actor=actor.id,
        v=json.dumps(source),
    )
    asset_profiles.event(
        db,
        actor,
        row.id,
        "Equipment register imported",
        s["status"] + " · " + s["legacy"],
    )
    enterprise.track(db, row.id, actor.id)
    log(db, actor, f"Operator sheet import #{row.id} row {d['index']}")
    return row.id


def reconcile(db, actor, rows, devices, matched):
    """Replace the older untagged counts only for these three fully itemized pools."""
    from backend import assets, enterprise
    from backend.main import Record, log

    totals = []
    for group, kind, expected in [
        ("LAYA", "Laptop", 58),
        ("LAYA", "Desktop", 6),
        ("Rentals", "Laptop", 12),
    ]:
        pool = [
            r
            for r in rows
            if r.asset
            and r.asset.get("group") == group
            and r.asset.get("type") == kind
            and r.asset.get("mode") == "Balance"
        ]
        require(len(pool) == 1, "Review balance pool.")
        old = pool[0]
        a = assets.Asset(**old.asset)
        covered = sum(
            1
            for d in devices
            if d["asset"]["group"] == group
            and d["asset"]["type"] == kind
            and d["stage"] != "Retired"
            and d["index"] not in matched
        )
        require(
            not old.archived
            and old.version == 1
            and a.live + a.stock == expected
            and covered >= expected,
            "The itemized pool changed. Reconcile manually.",
        )
        r = db.get(Record, old.id)
        enterprise.guard_edit(db, r)
        totals.append(
            dict(
                group=group,
                type=kind,
                live=a.live,
                stock=a.stock,
                faulty=a.faulty,
                covered=covered,
            )
        )
        log(
            db,
            actor,
            f"Itemized balance #{r.id} · {a.live} live, {a.stock} stock. Register covers {covered} devices.",
        )
        a.live = a.stock = a.faulty = 0
        assets.persist(db, r.id, a, r.stage)
        r.version += 1
        enterprise.track(db, r.id, actor.id)
    return totals


def verify(db, devices, ids):
    from backend import mobile
    from backend.main import Employee, workspace
    from backend.tenancy import sql

    manager = db.query(Employee).filter_by(role="Asset Manager").one()
    inventory = {
        r["id"]: r for r in workspace(manager, db)["records"] if r.get("sheet")
    }
    expected = defaultdict(set)
    keys = set()
    require(len(ids) == len(set(ids)) == len(devices), "Incorrect batch size.")
    for d, rid in zip(devices, ids):
        record = inventory[rid]
        a = record["asset"]
        require(
            record["stage"] == d["stage"]
            and record["sheet"]["legacy"] == d["source"]["legacy"]
            and record["sheet"]["parts"] == d["parts"]
            and record["assetKey"]
            and a["tag"] == d["asset"]["tag"]
            and a["serial"] == d["asset"]["serial"],
            f"Inventory verification failed, row {d['index']}",
        )
        keys.add(record["assetKey"])
        if d["employee"]:
            expected[d["employee"].casefold()].add(rid)
    require(len(keys) == len(ids), "Duplicate QR identifiers.")
    employees = []
    for e in db.query(Employee).order_by(Employee.name):
        name = e.name.casefold()
        if name not in expected:
            continue
        mine = mobile.personal_assets(e, db)
        require(
            {r["id"] for r in mine if r["id"] in ids} == expected[name],
            "Employee asset visibility error.",
        )
        require(
            not any(
                set(r)
                & {
                    "login",
                    "userAccount",
                    "adminAccount",
                    "previous",
                    "comments",
                    "remarks",
                    "notes",
                    "lan",
                    "wlan",
                    "asset_profile",
                }
                for r in mine
            ),
            "Unexpected personal asset fields.",
        )
        alias = sql(
            db, "select login_alias from employees where id=:u", u=e.id
        ).scalar()
        if e.role == "Team Member":
            w = workspace(e, db)
            require(
                w["employeePortalOnly"]
                and w["personalAssets"]
                and "IT assets" not in w["stages"]
                and not w["supportAgent"],
                "Employee profile is not sufficiently restricted.",
            )
        employees.append(
            dict(
                name=e.name,
                username=alias or db.info["company"]["profile"]["username"],
                department=e.department,
                role="Employee" if e.role == "Team Member" else e.role,
                assigned=len(expected[name]),
                id=e.id,
            )
        )
    require(len(expected) == len(employees), "Missing employee mappings.")
    return employees


def execute(path, apply, approved, verify_only, rehearse=False):
    devices, report = analyze(path)
    require(
        len(devices) == 108 and report["rows"] == 461,
        "Review revised source before proceeding.",
    )
    fingerprint = hashlib.sha256(
        json.dumps(devices, sort_keys=True).encode()
    ).hexdigest()
    dbpass = next(
        line.split("=", 1)[1]
        for line in Path(".env").read_text().splitlines()
        if line.startswith("POSTGRES_PASSWORD=")
    )
    from sqlalchemy import URL

    os.environ.update(
        CRM_TENANCY="1",
        DATABASE_URL=URL.create(
            "postgresql+pg8000",
            username="laya",
            password=dbpass,
            host="127.0.0.1",
            port=15432,
            database="laya",
        ).render_as_string(hide_password=False),
    )
    from backend.main import Session, engine, Employee, log
    from backend import saas, tenancy, asset_profiles
    from backend.tenancy import sql

    with Session(engine) as db:
        db.info["actor"] = "authorized local equipment import"
        tid = sql(
            db,
            """select id from laya_control.tenants where code='layatech' and slug='layatech'
             and name='Laya Tech Pvt. Ltd.' and status='Active'""",
        ).scalar_one()
        saas.lock(db, tid)
        lic = saas.licensed(db, tid)
        confirmed = sql(
            db,
            """select e.id from laya_shared.employees e join laya_shared.company_info i
            on i.tenant_id=e.tenant_id and i.admin_id=e.id and i.revision=1
            where e.tenant_id=:tid and e.role='Company CRM Administrator'""",
            tid=tid,
        ).scalar_one()
        before = sql(
            db,
            """select id,password,login_alias,name,email,department,role,team,branch
               from laya_shared.employees where tenant_id=:t order by id""",
            t=tid,
        ).all()
        batch = sql(
            db,
            "select data from laya_shared.asset_store where tenant_id=:tid and key=:key",
            tid=tid,
            key="register/" + fingerprint,
        ).scalar()
        if not batch and apply:
            require(
                approved == fingerprint,
                "Provide the reviewed sanitized preview fingerprint.",
            )
            require(
                hashlib.sha256((OUT / "before-import.dump").read_bytes()).hexdigest()
                == (OUT / "before-import.sha256").read_text(),
                "Backup verification failed.",
            )
            require(
                not (OUT / "activation.dpapi").exists(),
                "Check the earlier activation vault.",
            )
            authorize(db, tid, lic)
        db.info["license"] = saas.licensed(db, tid)
        tenancy.enter(db, tid)
        db.info["company"] = tenancy.settings(db)
        db.info["enabled"] = set(db.info["company"]["modules"]) & set(lic["modules"])
        actor = db.query(Employee).filter_by(role="Asset Manager").one()
        require(
            {"IT assets", "Employee app"} <= db.info["enabled"], "Modules unavailable."
        )
        if batch:
            employees = verify(db, devices, batch["ids"])
            print(
                f"Verified {len(batch['ids'])} devices and {len(employees)} employees. Already imported, zero writes."
            )
            return
        require(not verify_only, "No previous import found.")
        matched, rows = classify(db, devices)
        preview = [
            dict(
                index=d["index"],
                tag=d["asset"]["tag"],
                legacy=d["source"]["legacy"],
                category=d["source"]["type"],
                stage=d["stage"],
                serial=d["asset"]["serial"],
                employee=d["employee"],
                parts=len(d["parts"]),
                match=matched[d["index"]].id if d["index"] in matched else None,
            )
            for d in devices
        ]
        if not apply:
            write(
                "preview.json",
                dict(report=report, preview=preview, fingerprint=fingerprint),
            )
            print(
                "Sanitized preview",
                fingerprint,
                len(devices),
                "devices",
                len(matched),
                "existing",
            )
            return
        people, codes = provision(db, devices, db.get(Employee, confirmed))
        totals = reconcile(db, actor, rows, devices, matched)
        ids = [
            save_device(
                db,
                actor,
                d,
                people.get(d["employee"]),
                matched.get(d["index"]),
                fingerprint,
                report["review"],
            )
            for d in devices
        ]
        batch = dict(ids=ids, balances=totals)
        sql(
            db,
            "insert into asset_store(key,actor,data) values(:k,:u,cast(:b as jsonb))",
            k="register/" + fingerprint,
            u=actor.id,
            b=json.dumps(batch),
        )
        log(
            db,
            actor,
            f"Equipment register · {len(ids)} serialized records, {len(codes)} minimum-access employees",
        )
        db.flush()
        asset_profiles.enforce_storage(db)
        employees = verify(db, devices, ids)
        for r in rows:
            current = sql(
                db,
                "select asset_key,asset_history,asset from records where id=:id",
                id=r.id,
            ).one()
            require(
                r.asset_key == current.asset_key
                and (current.asset_history or [])[: len(r.asset_history or [])]
                == (r.asset_history or []),
                "Existing QR or history changed.",
            )
            if r.id not in ids and r.id not in [37, 38, 58]:
                require(current.asset == r.asset, "Unrelated equipment changed.")
        sql(db, "RESET ROLE")
        after = sql(
            db,
            """select id,password,login_alias,name,email,department,role,team,branch
               from laya_shared.employees where tenant_id=:t order by id""",
            t=tid,
        ).all()
        require(
            all(r in after for r in before) and len(after) == len(before) + len(codes),
            "Account preservation failed.",
        )
        for e in employees:
            if e["username"] in codes:
                expiry = sql(
                    db,
                    """insert into laya_control.password_change_required(identity,expires_at)
                    values(:i,now()+interval '7 days') returning expires_at""",
                    i=f"{tid}/{e['id']}",
                ).scalar_one()
                e.update(activation="Pending until " + expiry.isoformat(), change="Yes")
            else:
                require(e["id"] == confirmed, "Unmatched activation.")
                e.update(activation="Existing account", change="Unchanged")
        require(len(codes) == len(employees) - 1, "Unexpected account total.")
        report.update(
            created=len(ids) - len(matched),
            updated=len(matched),
            matched=len(matched),
            qrGenerated=len(ids) - len(matched),
            existingEmployees=1,
            newEmployees=len(codes),
            assignments=sum(e["assigned"] for e in employees),
            balances=totals,
            accessories=dict(Counter(p["kind"] for d in devices for p in d["parts"])),
            failed=0,
            existingUsersPreserved=len(before),
            existingRecordsPreserved=len(rows),
        )
        if rehearse:
            db.rollback()
            write("rehearsal.json", report)
            print("Verified transaction and rolled back rehearsal.")
            return
        vault(codes)
        db.commit()
        write("result.json", report)
        lines = [
            "Employee Name | Username | Department | Role | Assigned Asset Count | Activation Status | Password Change Required | Verification Status"
        ]
        for e in employees:
            lines.append(
                " | ".join(
                    [
                        e["name"],
                        e["username"],
                        e["department"],
                        e["role"],
                        str(e["assigned"]),
                        e["activation"],
                        e["change"],
                        "Verified in workspace and My Assets handlers",
                    ]
                )
            )
        (OUT / "Employees.txt").write_text("\n".join(lines), encoding="utf-8-sig")
        print(
            "Committed and verified",
            len(ids),
            "equipment rows and",
            len(codes),
            "new employee accounts.",
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("path", type=Path)
    parser.add_argument("--apply", metavar="PREVIEW_FINGERPRINT")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--rehearse", action="store_true")
    args = parser.parse_args()
    require(not (args.verify and args.apply), "Choose one mode.")
    require(
        OUT.is_dir() and not args.path.resolve().is_relative_to(Path.cwd()),
        "Use private output and external source.",
    )
    execute(args.path, bool(args.apply), args.apply, args.verify, args.rehearse)
