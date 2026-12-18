"""Repeatable synthetic demo, confined to an ephemeral PostgreSQL cluster."""

from .enterprise_fixture import initialize, create, key, call, client, guard
from backend.main import (
    Session,
    engine,
    Employee,
    hasher,
    stages,
    departments,
    now,
    registers,
)
from backend import access, enterprise, tenancy, delivery
from backend.tenancy import sql, enter, OPTIONS
import os, json, uuid, secrets, time
from datetime import date, timedelta, datetime, timezone
from pathlib import Path

JOBS = {
    "Organization Owner": ("Operations", "MD", "*"),
    "CEO or Managing Director": ("Operations", "CEO", "*"),
    "Sales Manager": (
        "Sales",
        "Manager",
        "Customers|Leads|Opportunities|Quotations|Sales orders|Tenders",
    ),
    "Sales Executive": (
        "Sales",
        "Team Member",
        "Customers|Leads|Opportunities|Quotations|Sales orders",
    ),
    "Pre-Sales Engineer": (
        "Sales",
        "Team Member",
        "Customers|Leads|Opportunities|Quotations|Services|Products",
    ),
    "Purchase Manager": (
        "Purchase",
        "Manager",
        "Purchase requests|Vendors|Purchase orders|Goods receipts",
    ),
    "Purchase Executive": (
        "Purchase",
        "Team Member",
        "Vendors|Purchase requests|Purchase orders",
    ),
    "Inventory Manager": (
        "Store",
        "Manager",
        "Inventory|Products|Stock requests|Goods receipts|IT assets",
    ),
    "Store Executive": (
        "Store",
        "Team Member",
        "Inventory|Stock requests|Goods receipts",
    ),
    "Project Manager": (
        "Operations",
        "Manager",
        "Projects|Customers|Sales orders|Expenses|Service visits",
    ),
    "Project Engineer": (
        "Operations",
        "Team Member",
        "Projects|Expenses|Service visits",
    ),
    "Service Manager": (
        "Support",
        "Manager",
        "Tickets|AMC contracts|FMS contracts|Service visits|IT assets",
    ),
    "Help Desk Executive": (
        "Support",
        "Team Member",
        "Customers|Tickets|Service visits",
    ),
    "Field Support Engineer": (
        "Support",
        "Team Member",
        "Tickets|Service visits|IT assets|Expenses",
    ),
    "Remote Support Engineer": ("Support", "Team Member", "Tickets|IT assets"),
    "Resident Engineer": (
        "Support",
        "Team Member",
        "Tickets|FMS contracts|Service visits",
    ),
    "Finance Manager": (
        "Accounts",
        "Manager",
        "Invoices|Receivables|Expenses|Sales orders|Purchase orders",
    ),
    "Accountant": ("Accounts", "Team Member", "Invoices|Expenses|Receivables"),
    "HR Manager": ("HR", "Manager", "Recruitment|Offboarding|Expenses"),
    "HR Executive": ("HR", "Team Member", "Recruitment|Offboarding"),
    "Payroll Administrator": ("HR", "Manager", "Payroll|Expenses"),
    "Reporting Manager": ("Operations", "Manager", "Projects|Expenses"),
    "Employee": ("Support", "Team Member", "Expenses"),
    "Customer": ("Sales", "Customer", ""),
    "Vendor": ("Purchase", "Vendor", ""),
    "Auditor": ("Accounts", "CEO", "*"),
}
COUNTS = {
    "Customers": 50,
    "Vendors": 30,
    "Products": 200,
    "Services": 40,
    "Leads": 100,
    "Opportunities": 50,
    "Quotations": 60,
    "Sales orders": 30,
    "Purchase requests": 50,
    "Purchase orders": 30,
    "Goods receipts": 30,
    "Inventory": 100,
    "Stock requests": 40,
    "Projects": 20,
    "Invoices": 50,
    "Receivables": 40,
    "IT assets": 150,
    "AMC contracts": 25,
    "FMS contracts": 10,
    "Tickets": 200,
    "Service visits": 55,
    "Tasks": 100,
    "Tenders": 10,
    "Expenses": 100,
    "Leave requests": 50,
    "Payroll": 150,
    "Recruitment": 15,
    "Offboarding": 5,
}
FIRST = "Aarav Priya Kavya Dev Nisha Rohan Kiran Anika Rahul Aditi".split()
LAST = "Raman Shah Kapoor Das Srinivasan Nair".split()
BRANCHES = ["HQ", "Madurai", "Kochi", "Pune", "Bengaluru"]


def label(job):
    return job.lower().replace(" ", "-") + "@example.org"


def seed(tid, code, pw):
    guard()
    with Session(engine) as db:
        enter(db, tid)
        cfg = tenancy.settings(db)
        deps = departments + ["Engineering", "Delivery"]
        cfg.update(
            branches=[dict(name=b, code="B" + str(i)) for i, b in enumerate(BRANCHES)],
            departments=deps,
        )
        sql(
            db,
            "update company_info set settings=cast(:cfg as jsonb)",
            cfg=json.dumps(cfg),
        )
        for d in deps:
            if d not in departments:
                db.add(access.Department(name=d))
            for b in BRANCHES:
                if b != "HQ" or d not in departments:
                    db.add(enterprise.Unit(branch=b, department=d, team="General"))
        hashed = hasher.hash(pw)
        users = {}
        people = []
        for i, job in enumerate([*JOBS, *["Employee"] * 26]):
            dep, role, modules = JOBS[job]
            user = Employee(
                name=FIRST[i % 10] + " " + LAST[i // 10],
                email=label(job) if i < len(JOBS) else f"user{i}@example.org",
                password=hashed,
                department=dep,
                branch="HQ" if i < len(JOBS) else BRANCHES[i % 5],
                role=role,
                team="General",
            )
            db.add(user)
            db.flush()
            users.setdefault(job, user)
            if role in registers.PORTALS:
                continue
            people.append(user)
            db.add(
                enterprise.Membership(
                    employee=user.id,
                    active=True,
                    joined=str(date.today() - timedelta(days=130)),
                    employment="Permanent",
                )
            )
            if i < 2:
                continue
            permissions = (
                ["View", "Value"]
                if job == "Auditor"
                else ["View", "Create", "Edit", "Value", "Notes", "Submit"]
                + (["Assign", "Approve", "Export"] if role == "Manager" else [])
            )
            kinds = (
                list(stages)
                if modules == "*"
                else ["Tasks", "Leave requests", *modules.split("|")]
            )
            name = "ROLE_" + str(min(i, 22)) if job == "Employee" else "ROLE_" + str(i)
            if i < len(JOBS):
                spec = access.Definition(
                    name=job,
                    code=name,
                    scope=access.maximum(user),
                    matrix={k: permissions for k in kinds},
                )
                profile = access.Profile(
                    author=people[0].id,
                    version=1,
                    code=name,
                    config=spec.model_dump(mode="json"),
                )
                db.add(profile)
                db.flush()
                if job == "Employee":
                    basic = profile
            else:
                profile = basic
            db.add(
                access.Binding(
                    employee=user.id, version=1, grants=[dict(id=profile.id)]
                )
            )
        db.flush()
        rows = {}
        stamp = datetime.now(timezone.utc)
        for kind, count in COUNTS.items():
            possible = [
                u
                for job, u in users.items()
                if JOBS[job][2] != "*"
                and u.role not in registers.PORTALS
                and (
                    kind in JOBS[job][2].split("|")
                    or kind in ("Tasks", "Leave requests")
                )
            ] or [people[0]]
            payload = []
            for i in range(count):
                owner = possible[i % len(possible)]
                if i == 0 and kind in registers.PORTALS["Customer"]:
                    owner = users["Customer"]
                if (
                    i == 0
                    and kind in registers.PORTALS["Vendor"]
                    and kind != "Purchase requests"
                ):
                    owner = users["Vendor"]
                prefix = [
                    "Oakwell",
                    "Vistara",
                    "Harbor",
                    "Evergreen",
                    "Cobalt",
                    "Lakeview",
                    "Cedar",
                ][i % 7]
                title = (
                    prefix
                    + " "
                    + {
                        "Customers": "Systems",
                        "Vendors": "Distribution",
                        "Tickets": [
                            "VPN outage",
                            "New laptop setup",
                            "Switch replacement",
                        ][i % 3],
                        "Products": [
                            "Ethernet switch",
                            "UPS battery",
                            "Wi-Fi access point",
                            "Server rack",
                        ][i % 4],
                        "Services": "Managed backup",
                        "Projects": "Datacenter migration",
                        "IT assets": "Workstation",
                        "Leads": "Branch expansion",
                        "AMC contracts": "Annual maintenance",
                        "FMS contracts": "Onsite support",
                        "Service visits": "Quarterly inspection",
                    }.get(kind, kind)
                    + " "
                    + str(i + 1)
                )
                due = date.today() + timedelta(days=i % 45 - 12)
                if kind == "Payroll":
                    due = date.today().replace(day=1)
                    for _ in range(i // 50):
                        due = (due - timedelta(days=1)).replace(day=1)
                    title = people[i % 50].name + " " + due.strftime("%b %Y")
                payload.append(
                    dict(
                        title=code.upper() + " " + title,
                        owner=owner.id,
                        stage=stages[kind][i % (5 if kind=="IT assets" else len(stages[kind]))],
                        amount=500 * (i + 1),
                        due=str(due),
                        created=(stamp - timedelta(days=i % 90)).isoformat(),
                    )
                )
            rows[kind] = list(
                sql(
                    db,
                    """insert into records(kind,title,owner,stage,amount,due,notes,version,created)
                select :k,title,owner,stage,amount,due,'Synthetic data',1,created from jsonb_to_recordset(cast(:v as jsonb))
                as x(title text,owner integer,stage text,amount integer,due text,created text) returning id""",
                    k=kind,
                    v=json.dumps(payload),
                ).scalars()
            )
            if kind=="IT assets":
                from backend.assets import Asset, persist
                for i,rid in enumerate(rows[kind]):
                    detail=Asset(group="Campus" if i%3 else "Rentals",type=["Laptop","Server","Switch","Printer"][i%4],tag=f"DEMO-{i+1:04d}",serial=f"EX-{i+1:06d}",location="HQ",floor=f"F{i%3+1}",make="Example",model=f"Series {i%5+1}",condition="Working" if i%5<2 else "Inspect",issue="Power" if i%5==4 else "")
                    persist(db,rid,detail,payload[i]["stage"])
            parent = next(
                (p for p in registers.SOURCES.get(kind, []) if p in rows), None
            )
            if parent:
                ids = rows[parent]
                links = [
                    dict(child=r, source=ids[i % len(ids)])
                    for i, r in enumerate(rows[kind])
                ]
                sql(
                    db,
                    "insert into record_sources(child,source) select child,source from jsonb_to_recordset(cast(:v as jsonb)) as x(child int,source int)",
                    v=json.dumps(links),
                )
        sql(
            db,
            """insert into mobile_grants(employee,state,features,shift)
            select id,'Active','["Attendance","Expense","Leave","Daily report"]'::jsonb,'General' from employees where role not in ('Customer','Vendor','Company CRM Administrator')""",
        )
        sql(
            db,
            """insert into punches(id,employee,kind,at,shift,status) select gen_random_uuid(),employee,kind,
          current_date-d+clocktime,'General','Recorded' from mobile_grants cross join generate_series(1,90) d
          cross join (values ('Punch in',time '09:00'),('Punch out',time '17:30')) t(kind,clocktime)""",
        )
        sql(
            db,
            """insert into mobile_reports(id,employee,kind,at,summary,status,amount)
            select gen_random_uuid(),employee,k,current_date-d,'Client visit and configuration',s,case when k='Expense' then 750 end
            from mobile_grants cross join (values ('Leave'),('Expense'),('Daily report')) t(k)
            cross join (values(1,'Pending'),(2,'Approved'),(3,'Rejected')) a(d,s)""",
        )
        md = people[0]
        policy = enterprise.Policy(
            kind="Purchase requests",
            branch="",
            department="",
            minimum=0,
            maximum=10000000,
            priority=1,
            levels=[[md.id]],
            enabled=True,
            author=md.id,
        )
        db.add(policy)
        db.flush()
        for r in sql(
            db,
            "select * from records where kind='Purchase requests' order by id limit 50",
        ).mappings():
            u = db.get(Employee, r["owner"])
            snap = {
                k: r[k] for k in ("kind", "title", "stage", "due", "notes", "amount")
            }
            snap.update(
                branch=u.branch,
                department=u.department,
                team=u.team,
                requester=u.name,
                levels=policy.levels,
                names={str(md.id): md.name},
            )
            db.add(
                enterprise.Review(
                    record=r["id"],
                    revision=1,
                    policy=policy.id,
                    requester=u.id,
                    snapshot=snap,
                    submitted=now(),
                )
            )
        db.commit()
        print(
            "Seeded",
            code,
            len(people),
            "staff and",
            sum(COUNTS.values()),
            "register entries",
            flush=True,
        )


def provision():
    password = secrets.token_urlsafe(24)
    platform = initialize(password)
    spec = next(
        p
        for p in call(platform, "admin/dashboard/overview")["plans"]
        if p["code"] == "CUSTOM"
    )
    call(platform, "platform/plans", dict(spec, seats=100), method="PUT")
    tenants = {}
    for code, name in [
        ("cedar", "Cedar Infrastructure Solutions"),
        ("ocean", "Ocean Cloud Services"),
    ]:
        tid = create(platform, code, name, seats=100)
        call(
            client(),
            "activation/activate",
            dict(
                code=code,
                token=key(tid),
                accept=True,
                password=password,
                confirm=password,
            ),
        )
        seed(tid, code, password)
        tenants[code] = tid
    return password, platform, tenants


def matrix(pw, platform, tenants):
    guard()
    results = []

    def record(job, checks):
        results.append(dict(role=job, checks=checks))
        print("PASS", job, flush=True)

    for code, tid in tenants.items():
        with Session(engine) as db:
            enter(db, tid)
            assert (
                dict(sql(db, "select kind,count(*) from records group by kind").all())
                == COUNTS
            )
            assert sql(db, "select count(*) from punches").scalar() == 9000
            assert sql(db, "select count(*) from reviews").scalar() == 50
            assert sql(db, "select count(*) from org_units").scalar() == 50
            assert sql(db, "select count(*) from record_sources").scalar() > 500
    assert len(call(platform, "organizations")) == 2
    call(platform, "platform/logout", {})
    call(platform, "organizations", status=403)
    record(
        "Platform Super Admin",
        ["bootstrap", "login", "directory", "logout", "denied after logout"],
    )

    def login(email, code="cedar"):
        c = client()
        call(c, "company-login", dict(workspace=code, email=email, password=pw))
        return c

    other = login(label("Organization Owner"), "ocean")
    other_lead = next(
        r["id"] for r in call(other, "workspace")["records"] if r["kind"] == "Leads"
    )
    for job in ["Organization Admin", *JOBS]:
        email = "admin@example.org" if job == "Organization Admin" else label(job)
        c = login(email)
        w = call(c, "workspace")
        assert w["user"]["email"] == email
        assert "OCEAN " not in json.dumps(w)
        call(c, "organizations", status=403)
        call(c, "email/configuration/status", status=403)
        checks = ["login", "workspace", "tenant filtering", "platform denial"]
        if job in registers.PORTALS:
            assert (
                w["portal"]
                and w["records"]
                and not set(w) & {"staff", "audit", "permissions"}
            )
            assert all(
                set(r) == {"id", "kind", "title", "stage", "due","version"} for r in w["records"]
            )
            assert set(w["stages"]) == set(registers.PORTALS[job])
            call(c, "mobile", status=403)
            call(c, "organization", status=403)
            call(c, "portal/request", dict(title="New request from " + job))
            call(c, "export/Tickets", status=403)
            assert len(call(c, "workspace")["records"]) == len(w["records"]) + 1
            checks += [
                "own records",
                "submission",
                "restricted fields",
                "directory, app and export denied",
            ]
        elif job == "Organization Admin":
            assert w["mobile"] == "manage" and not w["records"]
            assert len(call(c, "mobile/manage")["people"]) == 51
            from io import BytesIO
            from openpyxl import load_workbook

            month = date.today().replace(day=1) - timedelta(days=1)
            data = c.get(
                "/api/v1/mobile/manage/attendance?month=" + month.strftime("%Y-%m")
            )
            sheet = load_workbook(BytesIO(data.content)).active
            assert sheet.max_row == 51 and all(
                row[7] == month.day * 8.5 and row[6] == 0 for row in list(sheet.values)[1:]
            )
            checks += ["monthly hours and 50 payroll rows"]
            call(c, "export/Tasks", status=403)
            checks += ["app roster", "business denial"]
        else:
            dep, role, mods = JOBS[job]
            assert w["user"]["role"] == role and w["stages"]
            if mods != "*":
                assert set(w["stages"]) == {"Tasks", "Leave requests", *mods.split("|")}
            if job not in ["Organization Owner", "CEO or Managing Director"]:
                assert w["user"]["jobTitle"] == job
            assert len(call(c, "mobile")["punches"]) == 120
            call(c, "mobile/manage", status=403)
            data = dict(
                kind="Tasks", stage="Open", title=job + " check", owner=w["user"]["id"]
            )
            call(c, "records", data, 403 if job == "Auditor" else 200)
            if job == "Organization Owner":
                lead = next(r["id"] for r in w["records"] if r["kind"] == "Leads")
                item = dict(data, kind="Opportunities", stage="Discovery")
                call(c, "records", dict(item, source=other_lead), 403)
                created = call(c, "records", dict(item, source=lead))
                assert (
                    next(
                        r
                        for r in call(c, "workspace")["records"]
                        if r["id"] == created["id"]
                    )["source"]
                    == lead
                )
                checks += ["related record creation", "cross-tenant source denial"]
            if mods != "*":
                call(
                    c,
                    "export/Payroll" if "Payroll" not in mods else "export/Leads",
                    status=403,
                )
            checks += [
                "module list",
                "employee app",
                "app management denial",
                "create denied" if job == "Auditor" else "task creation",
            ]
        call(c, "logout", {})
        call(c, "workspace", status=401)
        record(job, checks + ["logout", "denied after logout"])
    assert len(results) == 28
    Path("docs/role-checks.json").write_text(
        json.dumps(
            dict(organizations=list(tenants), perOrganization=COUNTS, checks=results),
            indent=2,
        )
    )
    print("PASS 28 role checks")


def serve(pw):
    guard()
    # Only this short-lived local session can be stopped with this marker.
    folder = Path(os.environ["CRM_PRIVATE_DIR"])
    folder.mkdir(exist_ok=True, parents=True)
    access_file = folder / "demo-access.txt"
    access_file.write_text(
        "http://localhost:18768\nWorkspaces cedar and ocean\nTemporary passphrase "
        + pw
        + "\nplatform@example.org\nadmin@example.org\n"
        + "\n".join(map(label, JOBS))
    )
    access_file.chmod(0o600)
    print("Access details in", access_file, flush=True)
    print(
        "Create an empty file named stop in that folder to reset. Automatic stop in two hours.",
        flush=True,
    )
    end = time.monotonic() + 7200
    while time.monotonic() < end and not (folder / "stop").exists():
        time.sleep(1)
    access_file.unlink(missing_ok=True)
