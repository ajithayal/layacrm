"""Configure the Laya Tech showcase on the disposable test database only."""

import base64
import json
from pathlib import Path

from backend import access, enterprise
from backend.main import Employee, Session, engine, hasher
from backend.tenancy import ADMIN, enter, settings, sql

from .demo import label, provision
from .enterprise_fixture import guard

ACCOUNTS = {
    "md": "Organization Owner",
    "ceo": "CEO or Managing Director",
    "hrmanager": "HR Manager",
    "hr": "HR Executive",
    "salesmanager": "Sales Manager",
    "sales": "Sales Executive",
    "presales": "Pre-Sales Engineer",
    "projectmanager": "Project Manager",
    "servicemanager": "Service Manager",
    "support": "Field Support Engineer",
    "financemanager": "Finance Manager",
    "accountant": "Accountant",
    "procurement": "Purchase Manager",
    "inventory": "Inventory Manager",
    "warehouse": "Store Executive",
    "employee": "Employee",
    "customer": "Customer",
    "vendor": "Vendor",
    "auditor": "Auditor",
}
EXTRA = {
    "cto": (
        "Chief Technology Officer",
        "IT Infrastructure",
        "CEO",
        ["Projects", "Tickets", "IT assets", "Service visits"],
    ),
    "gm": (
        "General Manager",
        "Management",
        "Management",
        ["Projects", "Customers", "Sales orders", "Tasks"],
    ),
    "bdm": (
        "Business Development Manager",
        "Business Development",
        "Manager",
        ["Customers", "Leads", "Opportunities", "Quotations"],
    ),
    "technicalmanager": (
        "Technical Manager",
        "Technical Support",
        "Manager",
        ["Projects", "Tickets", "Service visits", "IT assets"],
    ),
    "sysadmin": (
        "System Administrator",
        "IT Infrastructure",
        "Team Member",
        ["IT assets", "Tickets", "Tasks"],
    ),
    "networkengineer": (
        "Network Engineer",
        "Networking & Security",
        "Team Member",
        ["IT assets", "Tickets", "Service visits", "Tasks"],
    ),
    "cloudengineer": (
        "Cloud Engineer",
        "Cloud & DevOps",
        "Team Member",
        ["Projects", "Tickets", "Tasks"],
    ),
    "developer": (
        "Software Developer",
        "Software Development",
        "Team Member",
        ["Projects", "Tasks", "Tickets"],
    ),
    "assetmanager": ("Asset Manager", "Asset Management", "CEO", ["IT assets"]),
}
DEPARTMENTS = [
    "Management",
    "Human Resources",
    "Sales",
    "Presales",
    "Business Development",
    "IT Infrastructure",
    "Technical Support",
    "Project Management",
    "Service Operations",
    "Networking & Security",
    "Cloud & DevOps",
    "Software Development",
    "Procurement",
    "Finance & Accounts",
    "Warehouse & Inventory",
    "Asset Management",
    "Administration",
]
CITIES = [
    "Chennai",
    "Bengaluru",
    "Mumbai",
    "Noida",
    "Bhubaneswar",
    "Ahmedabad",
    "Hyderabad",
]


def configure(password: str | None = None, commercial: bool = False):
    guard()
    generated, _, tenants = provision()
    password = password or generated
    hashed = hasher.hash(password)
    tenant = tenants["cedar"]
    with Session(engine) as db:
        sql(
            db,
            "update laya_control.platform set email='superadmin@example.invalid',password=:p",
            p=hashed,
        )
        sql(
            db,
            """update laya_control.tenants
          set code='layatech-demo',slug='layatech-demo' where id=:t""",
            t=tenant,
        )
        enter(db, tenant)
        config = settings(db)
        profile = config["profile"]
        profile.update(
            display="Laya Tech Pvt. Ltd.",
            brandMode="logo",
            logoPosition="left",
            legal="Laya Tech Private Limited",
            code="layatech-demo",
            slug="layatech-demo",
            website="https://layatech.com/",
            official="info@example.org",
            support="support@example.org",
            phone="9000000000",
            country="India",
            timezone="Asia/Kolkata",
            currency="INR",
            corporate="Chennai, India",
            registered="Chennai, India",
            description="IT infrastructure and systems integration, cloud, networking, cybersecurity and managed services.",
            registration="",
            gst="",
            pan="",
        )
        logo = Path(".local/laya-demo/logo.jpg")
        if logo.is_file():
            profile["logo"] = (
                "data:image/jpeg;base64," + base64.b64encode(logo.read_bytes()).decode()
            )
        config["business"].update(base="INR", year="April to March")
        config.update(
            branches=config["branches"]
            + [
                dict(name=city, code=city.upper()[:3])
                for city in CITIES
                if city not in {entry["name"] for entry in config["branches"]}
            ],
            departments=list(dict.fromkeys([*DEPARTMENTS, *config["departments"]])),
        )
        sql(
            db,
            "update company_info set settings=cast(:c as jsonb)",
            c=json.dumps(config),
        )
        for name in DEPARTMENTS:
            sql(
                db,
                "insert into custom_departments(name) values(:n) on conflict do nothing",
                n=name,
            )
        for city in CITIES:
            for department in DEPARTMENTS:
                sql(
                    db,
                    "insert into org_units(branch,department,team) values(:b,:d,'General') on conflict do nothing",
                    b=city,
                    d=department,
                )
        sql(db, "update employees set password=:p", p=hashed)
        sql(db, "update employees set login_alias='admin' where role=:r", r=ADMIN)
        for alias, job in ACCOUNTS.items():
            sql(
                db,
                "update employees set login_alias=:a where email=:e",
                a=alias,
                e=label(job),
            )
        if commercial:
            aliases = (
                "salesmanager",
                "procurement",
                "inventory",
                "servicemanager",
                "projectmanager",
                "financemanager",
            )
            for alias in aliases:
                employee_id = sql(
                    db, "select id from employees where login_alias=:a", a=alias
                ).scalar_one()
                binding = db.get(access.Binding, employee_id)
                profile_row = db.get(access.Profile, binding.grants[0]["id"])
                config_copy = dict(profile_row.config)
                config_copy["matrix"] = {
                    **config_copy["matrix"],
                    "Commercial cases": ["View", "Create", "Edit", "Submit"],
                }
                profile_row.config = config_copy
        md = sql(db, "select id from employees where login_alias='md'").scalar_one()
        for alias, (title, department, role, modules) in EXTRA.items():
            user = Employee(
                name=title + " (Demo)",
                email=alias + "@example.invalid",
                password=hashed,
                department=department,
                branch="HQ",
                role=role,
                team="General",
            )
            db.add(user)
            db.flush()
            sql(
                db,
                "update employees set login_alias=:a where id=:u",
                a=alias,
                u=user.id,
            )
            db.add(enterprise.Membership(employee=user.id, active=True, manager=md))
            actions = ["View", "Create", "Edit", "Submit", "Value", "Notes"]
            if access.maximum(user):
                actions += ["Assign", "Approve", "Export"]
            spec = access.Definition(
                name=title,
                code="DEMO_" + alias.upper(),
                scope=access.maximum(user),
                matrix={kind: actions for kind in modules},
            )
            grant = access.Profile(
                author=md,
                version=1,
                code=spec.code,
                config=spec.model_dump(mode="json"),
            )
            db.add(grant)
            db.flush()
            db.add(
                access.Binding(employee=user.id, version=1, grants=[dict(id=grant.id)])
            )
        sql(
            db,
            """insert into mobile_grants(employee,state,features,shift,required_minutes)
            select id,'Active','["Attendance","Daily report","Expense","Leave"]'::jsonb,'Demo general shift',480
            from employees where role not in ('Customer','Vendor')
            on conflict(tenant_id,employee) do update set required_minutes=excluded.required_minutes""",
        )
        # Ayal is on another database. The fixture disables SMTP delivery.
        db.commit()
    return password
