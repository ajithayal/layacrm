"""Synthetic identities and local outbox checks, only in isolated_pg clusters."""

import os, uuid, json, subprocess, secrets
from datetime import date, timedelta
from fastapi.testclient import TestClient
from backend.main import app, Session, engine
from backend.tenancy import sql, OPTIONS
from backend import delivery


def guard():
    if not (
        engine.url.database.startswith("qa_ui_")
        and engine.url.host == "127.0.0.1"
        and os.environ.get("QA_PASSWORD")
        and os.environ.get("CRM_PRIVATE_DIR")
        and engine.url.port == int(os.environ["QA_PG_PORT"])
    ):
        raise RuntimeError("Requires tools.isolated_pg")
    delivery.smtp = lambda *args: (_ for _ in ()).throw(
        RuntimeError("No external mail in fixtures")
    )


def client():
    return TestClient(app, base_url="https://testserver", headers={"x-laya": "web"})


def call(c, path, data=None, status=200, method=None):
    r = c.request(
        method or ("POST" if data is not None else "GET"), "/api/v1/" + path, json=data
    )
    assert r.status_code == status, (path, r.status_code)
    return r.json()


def initialize(password):
    guard()
    c = client()
    login = dict(email="platform@example.org", password=password)
    call(c, "platform/bootstrap", dict(login, key=os.environ["CRM_BOOTSTRAP"]))
    call(c, "platform/login", login)
    return c


def create(c, code, name, plan="CUSTOM", seats=10, modules=None):
    p = dict(
        legal=name,
        type="Private",
        industry="IT Services",
        registration="DEMO-123",
        gst="TEST",
        pan="TEST",
        description="Demonstration",
        registered="Example Road",
        line1="Example Road",
        country="India",
        state="Tamil Nadu",
        city="Chennai",
        district="Chennai",
        postal="600001",
        contact="Asha Rao",
        first="Asha",
        last="Rao",
        designation="Admin",
    )
    p.update(
        code=code,
        website="https://example.org",
        official="hello@example.org",
        phone="1234567890",
        mobile="1234567890",
        adminMobile="1234567890",
        logo="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==",
    )
    terms = dict(
        plan=plan,
        kind="Annual",
        starts=str(date.today()),
        ends=str(date.today() + timedelta(days=364)),
        seats=seats,
        branches=5,
        storage=512,
        modules=modules or OPTIONS,
    )
    return call(
        c,
        "organizations",
        dict(
            requestId=str(uuid.uuid4()),
            profile=p,
            email="admin@example.org",
            license=terms,
        ),
    )["id"]


def key(tid, kind="Activation", email="admin@example.org"):
    with Session(engine) as db:
        rows = sql(
            db,
            "select payload from laya_control.outbox where tenant=:t and kind=:k and payload is not null order by id desc",
            t=tid,
            k=kind,
        )
        for row in rows:
            obj = json.loads(delivery.unseal(row.payload))
            if email in obj.values():
                return obj["link"].split("/")[-1]
    raise RuntimeError("Missing test email")


def browser():
    pw = secrets.token_urlsafe(22)
    c = initialize(pw)
    tid = create(
        c,
        "demo",
        "Cloudline IT",
        modules=["Tasks", "Employee app", "Tickets", "Projects", "Leave requests"],
    )
    for stage, email in [
        ("Activation", "admin@example.org"),
        ("Employee", "arun@example.org"),
    ]:
        env = {
            k: v
            for k, v in os.environ.items()
            if k
            in (
                "PATH",
                "TEMP",
                "TMP",
                "USERPROFILE",
                "SystemRoot",
                "LOCALAPPDATA",
                "APPDATA",
                "PROGRAMFILES",
                "ProgramFiles",
                "ProgramFiles(x86)",
                "SYSTEMROOT",
            )
        }
        subprocess.run(
            ["node", "tools/enterprise.mjs", stage],
            check=True,
            env=dict(env, QA_KEY=key(tid, stage, email), QA_USER_PASSWORD=pw),
        )
