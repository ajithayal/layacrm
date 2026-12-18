"""Run exclusively in the disposable PostgreSQL fixture. No external mail."""

import os, uuid, base64
from datetime import date, timedelta
from fastapi.testclient import TestClient


def run():
    from backend.main import app, engine, Session
    from backend.tenancy import sql
    from backend import delivery as mail

    assert engine.url.database.startswith("qa_ui_") and os.environ.get("QA_PASSWORD")

    def client():
        return TestClient(app, base_url="https://testserver", headers={"x-laya": "web"})

    def call(c, path, data=None, status=200, method=None):
        res = c.request(
            method or ("POST" if data is not None else "GET"),
            "/api/v1/" + path,
            json=data,
        )
        assert res.status_code == status, (
            path,
            res.status_code,
            res.text[:150] if res.status_code >= 400 else "",
        )
        return res.json()

    def query(q, **kw):
        with Session(engine) as db:
            result = sql(db, q, **kw)
            v = result.scalar() if result.returns_rows else None
            db.commit()
            return v

    admin = client()
    cred = dict(email="ops@example.org", password="Password-only-for-tests")
    call(admin, "platform/bootstrap", dict(cred, key=os.environ["CRM_BOOTSTRAP"]))
    call(admin, "platform/login", cred)
    call(client(), "organizations", status=403)
    info = call(admin, "admin/dashboard/overview")
    assert not info["organizations"]
    today = date.today()
    terms = dict(
        plan="CUSTOM",
        kind="Monthly",
        starts=str(today),
        ends=str(today + timedelta(days=29)),
        seats=2,
        branches=1,
        storage=5,
        modules=["Tasks", "Employee app"],
    )
    users = []

    def key(tid):
        q = query(
            "select payload from laya_control.outbox where tenant=:t and kind='Activation' order by id desc limit 1",
            t=tid,
        )
        import json

        return json.loads(mail.unseal(q))["link"].split("/")[-1]

    for code in ["north", "south"]:
        p = {
            k: "Test"
            for k in "legal code type industry registration gst pan website description registered line1 country state district city postal official phone contact mobile first last adminMobile designation logo".split()
        }
        p.update(
            code=code,
            website="https://example.org",
            official="hello@example.org",
            phone="1234567890",
            mobile="1234567890",
            adminMobile="1234567890",
            logo="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==",
        )
        body = dict(
            requestId=str(uuid.uuid4()), profile=p, email=cred["email"], license=terms
        )
        r = call(admin, "organizations", body)
        tid = r["id"]
        assert r["status"] == "Pending Activation" and r["email_status"] == "Pending"
        assert call(admin, "organizations", body)["id"] == tid
        assert (
            query("select count(*) from laya_control.outbox where tenant=:t", t=tid)
            == 2
        )
        call(admin, "organizations", dict(body, requestId=str(uuid.uuid4())), 409)
        call(client(), "company-login", dict(cred, workspace=code), 403)
        token = key(tid)
        call(client(), "activation/validate", dict(token="bad"), 410)
        call(client(), "activation/validate", dict(token=token, code="other"), 410)
        if code == "north":
            call(admin, "organizations/" + tid + "/resend-activation", {})
            call(client(), "activation/validate", dict(token=token), 410)
            query(
                "update laya_control.codes set expires=now()-interval '2 hours' where tenant=:t",
                t=tid,
            )
            call(client(), "activation/validate", dict(token=key(tid)), 410)
            call(admin, "organizations/" + tid + "/resend-activation", {})
            token = key(tid)
        call(client(), "activation/validate", dict(token=token))
        activation = dict(
            token=token,
            code=code,
            password=cred["password"],
            confirm=cred["password"],
            accept=True,
        )
        call(client(), "activation/activate", activation)
        call(client(), "activation/activate", activation, 410)
        owner = client()
        call(owner, "company-login", dict(cred, workspace=code))
        call(owner, "organizations", status=403)
        call(owner, "email/configuration/status", status=403)
        call(
            owner,
            "organization/units",
            dict(branch="Extra", department="Sales", team="A"),
            409,
        )
        user = dict(
            name="Director",
            role="MD",
            branch="HQ",
            email="md@example.org",
            password=cred["password"],
        )
        call(owner, "employees", user)
        call(
            owner,
            "employees",
            dict(user, email="other@example.org", role="Team Member"),
            409,
        )
        biz = client()
        call(
            biz,
            "company-login",
            dict(email=user["email"], password=user["password"], workspace=code),
        )
        w = call(biz, "workspace")
        assert list(w["stages"]) == ["Tasks"]
        call(
            biz,
            "records",
            dict(
                title="private " + code,
                owner=w["user"]["id"],
                kind="Tasks",
                stage="Open",
            ),
        )
        call(biz, "export/Leads", status=403)
        personal = call(biz, "mobile")
        assert not personal["configured"] and not personal["features"]
        call(biz, "mobile/punch", dict(id=str(uuid.uuid4()), kind="Punch in"), 403)
        call(biz, "mobile/manage", status=403)
        release = dict(
            employees=[w["user"]["id"]],
            action="Release",
            features=["Attendance", "Daily report"],
            shift="General",
            geo=dict(lat=10, lon=78, radius=100),
        )
        call(owner, "mobile/manage", release)
        import json

        employee_key = json.loads(
            mail.unseal(
                query(
                    "select payload from laya_control.outbox where kind='Employee' and tenant=:t",
                    t=tid,
                )
            )
        )["link"].split("/")[-1]
        call(client(), "activation/activate", dict(activation, token=employee_key))
        call(biz, "workspace", status=401)
        call(
            biz,
            "company-login",
            dict(email=user["email"], password=user["password"], workspace=code),
        )
        assert call(biz, "workspace")["mobile"] == "employee"
        call(
            biz,
            "mobile/report",
            dict(kind="Daily report", summary="Completed site visit"),
        )
        call(
            biz, "mobile/report", dict(kind="Expense", amount=2, summary="Travel"), 403
        )

        def punch(kind, **kwargs):
            return dict(id=str(uuid.uuid4()), kind=kind, **kwargs)

        item = punch("Punch in", lat=10, lon=78, accuracy=10)
        call(biz, "mobile/punch", item)
        call(biz, "mobile/punch", item)
        call(biz, "mobile/punch", punch("Punch in"), 409)
        call(biz, "mobile/punch", punch("Break"))
        call(biz, "mobile/punch", punch("Resume"))
        assert (
            call(biz, "mobile/punch", punch("Punch out", lat=11, lon=78, accuracy=10))[
                "status"
            ]
            == "Pending"
        )
        events = call(owner, "mobile/manage")["punches"]
        assert len(events) == 4
        call(
            owner,
            "mobile/manage/review",
            dict(kind="punches", id=events[0]["id"], result="Approved"),
        )
        from openpyxl import load_workbook
        from io import BytesIO

        month = date.today().strftime("%Y-%m")
        path = "/api/v1/mobile/manage/attendance?month=" + month
        assert biz.get(path).status_code == 403
        sheet = load_workbook(BytesIO(owner.get(path).content)).active
        assert sheet["F2"].value == 1 and sheet["G2"].value == 0
        book = load_workbook(
            BytesIO(biz.get("/api/v1/export/Tasks?excel=true").content)
        )
        assert book.active["B2"].value == "private " + code
        call(owner, "mobile/manage", dict(release, action="Revoke"))
        call(biz, "workspace", status=401)
        call(
            biz,
            "company-login",
            dict(email=user["email"], password=user["password"], workspace=code),
        )
        call(biz, "mobile", status=403)
        print(
            "PASS app release, activation, punch sequence, location exception, approval and revocation",
            flush=True,
        )
        users.append((tid, owner, biz, token))
    a, b = users
    assert a[0] != b[0] and a[3] != b[3]
    assert len(call(admin, "organizations")) == 2
    assert "private south" not in a[2].get("/api/v1/export/Tasks").text
    print(
        "PASS provisioning, role limits, activation and replay, tenant scope",
        flush=True,
    )
    path = "organizations/" + a[0]
    call(admin, path)
    backup = call(admin, path + "/backup", {})
    bp = "platform/backups/" + backup["id"]
    # Emulate the archived report shape from before employee portal migration 9.
    from backend import recovery
    import json

    archive = recovery.path(backup["id"])
    cipher = mail.cipher()
    older = json.loads(cipher.decrypt(archive.read_bytes()))
    assert older["tables"]["mobile_reports"]
    for report in older["tables"]["mobile_reports"]:
        report.pop("details", None)
    archive.write_bytes(cipher.encrypt(json.dumps(older).encode()))
    call(admin, bp + "/verify", {})
    call(admin, path + "/suspend", dict(reason="Recovery check"))
    call(a[1], "workspace", status=401)
    call(admin, bp + "/restore", dict(confirm="south"), 409)
    call(admin, bp + "/restore", dict(confirm="north"))
    assert len(call(b[2], "workspace")["records"]) == 1
    call(admin, path + "/reactivate", {})
    call(a[1], "company-login", dict(cred, workspace="north"))
    query(
        "update laya_control.licenses set starts=current_date-10,ends=current_date-1 where tenant=:t",
        t=a[0],
    )
    call(a[1], "workspace", status=401)
    call(client(), "company-login", dict(cred, workspace="north"), 403)
    r = call(admin, path)
    call(admin, "licenses/" + a[0] + "/renew", dict(terms, version=r["version"]))
    call(a[1], "company-login", dict(cred, workspace="north"))
    call(admin, "licenses/" + a[0] + "/revoke", {})
    call(a[1], "workspace", status=401)
    full = call(admin, "platform/backups", {})
    call(admin, "platform/backups/" + full["id"] + "/verify", {})
    print("PASS encrypted platform dump and archive validation")
    print("PASS suspension, restore, expiry, renewal and revocation", flush=True)
    password = "abcd efgh ijkl mnop"
    mail.smtp = lambda *_: None
    status = call(
        admin, "email/configuration/password", dict(password=password), method="PUT"
    )
    assert (
        status["configured"]
        and "secret" not in status
        and "password" not in str(status)
    )
    assert password.replace(" ", "") not in query(
        "select secret from laya_control.mail_service"
    )
    assert call(admin, "email/test-connection", {})["result"] == "Connected"
    job = call(admin, "email/send-test", {})["id"]

    def fail(*a):
        raise TimeoutError()

    mail.smtp = fail
    while mail.deliver_one():
        pass
    assert (
        query("select state from laya_control.outbox where id=:i", i=job) == "Retrying"
    )
    call(admin, "email/queue/" + str(job) + "/retry", {})
    sent = []
    mail.smtp = lambda pw, msg: sent.append(msg)
    while mail.deliver_one():
        pass
    assert len(sent) == 1 and sent[0]["To"] == mail.SENDER
    call(admin, "email/queue/" + str(job) + "/retry", {}, 409)
    query(
        "update laya_control.licenses set ends=current_date+7 where tenant=:t", t=b[0]
    )
    with Session(engine) as db:
        mail.reminders(db)
        mail.reminders(db)
        db.commit()
    assert (
        query(
            "select count(*) from laya_control.outbox where kind='License expiry reminder'"
        )
        == 1
    )
    call(admin, "platform/mode", dict(public=True))
    call(client(), "registration/send-code", dict(name="Demo", email=cred["email"]), 422)
    info = call(client(), "registration/send-code", dict(name=" Demo "))
    assert set(info) == {"request","state","configured"}
    call(client(), "registration/send-code", dict(name="demo"), 429)
    token = json.loads(
        mail.unseal(
            query(
                "select payload from laya_control.outbox where kind='Invitation' order by id desc limit 1"
            )
        )
    )["body"].split()[-1]
    call(client(), "registration/open", dict(token=token,name="Other"), 403)
    draft = call(client(), "registration/open", dict(token=token,name="demo"))
    assert draft["name"] == "Demo" and draft["email"] == mail.SENDER
    sent = []
    mail.smtp = lambda password, msg: sent.append(msg)
    while mail.deliver_one():
        pass
    invitation = next(m for m in sent if m["Subject"] == "LAYA CRM organization invitation")
    assert invitation["To"] == mail.SENDER and mail.SENDER in invitation["From"]
    assert not invitation["Cc"] and not invitation["Bcc"]
    status = "registration/status/" + info["request"]
    assert call(client(), status)["state"] == "Sent"
    data = dict(
        token=token,
        profile=dict(
            legal="Demo",
            display="Trial",
            first="Asha",
            last="Rao",
            username="ops",
            branch="HQ",
            department="Sales",
            code="trialsite",
            slug="trialsite",
        ),
        branches=[dict(name="HQ", code="HQ")],
        departments=["Sales"],
        business={},
        modules=["Tasks"],
        step=7,
        confirmation=True,
        password=cred["password"],
        files=[],
    )
    call(client(), "registration/launch", data)
    assert call(client(), status)["state"] == "Used"
    call(client(), "registration/open", dict(token=token,name="Demo"), 410)
    print("PASS organization-bound invitations, restricted delivery, resend and replay checks")
    assert query(
        "select l.kind='Trial' and l.ends-l.starts=13 and seats=10 from laya_control.licenses l join laya_control.tenants t on t.id=l.tenant where t.code='trialsite'"
    )
    call(
        client(),
        "password/forgot",
        dict(workspace="trialsite", email=mail.SENDER),
    )
    reset = json.loads(
        mail.unseal(
            query(
                "select payload from laya_control.outbox where kind='Reset' order by id desc limit 1"
            )
        )
    )["link"].split("/")[-1]
    reset_data = dict(
        token=reset,
        code="trialsite",
        password="New-temporary-qa-password",
        confirm="New-temporary-qa-password",
        accept=True,
    )
    call(client(), "activation/activate", reset_data)
    call(client(), "activation/activate", reset_data, 410)
    call(
        client(),
        "company-login",
        dict(
            workspace="trialsite",
            email=mail.SENDER,
            password=reset_data["password"],
        ),
    )
    print("PASS public trial limits and password recovery")
    print(
        "PASS encrypted SMTP, simulated acceptance, timeout, manual retry and reminder deduplication",
        flush=True,
    )
