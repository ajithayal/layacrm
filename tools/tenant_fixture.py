"""Run only with the local Docker test server, using a new database."""

import sys, os, uuid, time, subprocess, threading, secrets
from pathlib import Path
from sqlalchemy import create_engine, text
import uvicorn

password = (
    os.getenv("QA_PASSWORD")
    or Path(".env").read_text().split("POSTGRES_PASSWORD=")[1].splitlines()[0]
)
port = int(os.getenv("QA_PG_PORT", os.getenv("CRM_DB_PORT", "15432")))
url = f"postgresql+pg8000://laya:{password}@127.0.0.1:{port}/"
admin = create_engine(url + "postgres", isolation_level="AUTOCOMMIT")
name = "qa_ui_" + uuid.uuid4().hex
with admin.connect() as c:
    c.execute(text("create database " + name))
try:
    os.environ.update(
        DATABASE_URL=url + name,
        CRM_BOOTSTRAP=secrets.token_hex(24),
        CRM_TENANCY="1",
        CRM_BUILD=os.environ.get("QA_BUILD_DIR") or (
            ".local/tenant-before"
            if "before" in sys.argv
            else (
                ".local/employee-leave-dist"
                if "laya-leave" in sys.argv
                else (
                    ".local/employee-dist"
                    if "laya-employee" in sys.argv
                    else (
                        ".local/people-final-dist"
                        if "laya-people" in sys.argv
                        else (
                            ".local/branding-dist"
                            if "laya-branding" in sys.argv
                            else "dist"
                        )
                    )
                )
            )
        ),
    )
    os.environ.pop("CRM_SMTP", None)
    from backend.main import app, engine

    assert engine.url.database == name
    if {
        "laya-demo",
        "laya-workflows",
        "laya-approvals",
        "laya-commercial",
        "laya-menu",
        "laya-branding",
        "laya-people",
        "laya-employee",
        "laya-leave",
    }.intersection(sys.argv):
        from .laya_demo import configure

        laya_password = configure(
            os.environ.pop("LAYA_DEMO_PASSWORD", None),
            commercial="laya-commercial" in sys.argv,
        )
    if os.getenv("QA_ITSM") == "1" and "laya-demo" in sys.argv:
        from .enterprise_fixture import guard
        from backend.main import Session, Record, now
        from backend.tenancy import enter, sql
        import json
        guard()
        with Session(engine) as db:
            enter(db, sql(db,"select id from laya_control.tenants where code='layatech-demo'").scalar_one())
            employee = sql(db,"select id,name from employees where login_alias='employee'").one()
            owner = sql(db,"select id from employees where login_alias='support'").scalar_one()
            if os.getenv("QA_NAVIGATION")=="1":
                # Match the dedicated, IT-only profile in this disposable tenant.
                sql(db, "update employees set role='Asset Manager' where login_alias='assetmanager'")
            device = Record(kind="IT assets",owner=owner,title="QA monitor",stage="Assigned",created=now())
            db.add(device)
            db.flush()
            sql(db,"""update records set asset=cast(:asset as jsonb),asset_profile=cast(:profile as jsonb)
                where id=:id""", id=device.id,
                asset=json.dumps(dict(mode="Device",type="Monitor",custodian=employee.name,tag="QA-ITSM-01")),
                profile=json.dumps(dict(facts=dict(employeeId=str(employee.id)))))
            if os.getenv("QA_QR_STUDIO")=="1":
                sql(db,"update records set asset_key=:k where id=:r",k=uuid.uuid4(),r=device.id)
            if os.getenv("QA_QR_STUDIO")=="1":
                with engine.begin() as migration:
                    for _ in range(2):
                        for statement in Path("tools/qr_indexes.sql.in").read_text().split(";"):
                            if statement.strip():
                                migration.execute(text(statement))
                third=Record(kind="IT assets",owner=owner,title="QA portable",stage="In stock",created=now())
                db.add(third)
                db.flush()
                sql(db,"update records set asset=cast(:a as jsonb) where id=:r",r=third.id,a=json.dumps(dict(mode="Device",type="QA New Category",tag="QA-MISSING")))
            second = Record(kind="IT assets",owner=owner,title="QA spare",stage="In stock",created=now())
            db.add(second)
            db.flush()
            sql(db,"update records set asset=cast(:a as jsonb),asset_key=:key where id=:id",
                id=second.id,key=uuid.uuid4(),a=json.dumps(dict(mode="Device",type="Monitor",tag="QA-STOCK")))
            if os.getenv("QA_SERVER_MANAGER")=="1":
                from backend import server_manager as sm
                from contextlib import nullcontext
                original_validation = sm.validate_server
                def synthetic_validation(cfg,mode,policy,password,**kwargs):
                    return original_validation(cfg,mode,lambda *args:{},password,
                        probe=lambda *args:dict(serial="QA32",serviceTag="QA32",actions=["On"],power="On"),
                        controller=lambda *args:nullcontext(),tcp=lambda *args,**kwargs:nullcontext(),
                        os_probe=lambda *args:dict(serial="QA32",shutdown=True,missing=[]))
                sm.validate_server=synthetic_validation
                sql(db,"update records set title='QA simulation server',asset=cast(:a as jsonb) where id=:r",r=second.id,
                    a=json.dumps(dict(mode="Device",type="Server",tag="QA-SERVER",serial="QA32")))
            db.commit()
    if os.getenv("QA_TEAM_ACTIVITY") == "1" and "laya-demo" in sys.argv:
        from .enterprise_fixture import guard
        from backend.main import Session
        from backend.tenancy import enter, sql
        guard()
        with Session(engine) as db:
            enter(db, sql(db, "select id from laya_control.tenants where code='layatech-demo'").scalar_one())
            sql(db, """update employees set branch='Head Office', department='Support', team='Field',
                role=case when login_alias='servicemanager' then 'Team Leader' else 'Team Member' end
                where login_alias in ('servicemanager','support','employee')""")
            sql(db, """delete from profile_assignments where employee in
                (select id from employees where login_alias in ('servicemanager','support'))""")
            db.commit()
    if os.getenv("DASHBOARD_DEMO_PASSWORD") and "laya-demo" in sys.argv:
        from .dashboard_demo import seed
        seed()
    if set(sys.argv) & {"matrix", "demo", "roles", "ops", "ops-ui", "labels"}:
        from . import demo

        pw, platform, tenants = demo.provision()
        if "ops" in sys.argv:
            from .operations_test import run

            try:
                run(pw, platform, tenants)
            finally:
                engine.dispose()
            sys.exit(0)
        if "matrix" in sys.argv:
            try:
                demo.matrix(pw, platform, tenants)
            finally:
                engine.dispose()
            sys.exit(0)
    if "accept" in sys.argv:
        from .acceptance import run

        try:
            run()
        finally:
            engine.dispose()
        sys.exit(0)
    if "after" in sys.argv or "before" in sys.argv:
        import tempfile, json
        from backend import delivery

        capture_dir = tempfile.TemporaryDirectory()
        os.environ["QA_CAPTURE"] = str(Path(capture_dir.name) / "invitation.json")
        enqueue = delivery.enqueue

        def capture(db, kind, to, subject, body, *args, **kwargs):
            result = enqueue(db, kind, to, subject, body, *args, **kwargs)
            if kind == "Invitation":
                assert to == delivery.SENDER and engine.url.database == name
                Path(os.environ["QA_CAPTURE"]).write_text(
                    json.dumps(dict(to=to, token=body.split()[-1]))
                )
            return result

        delivery.enqueue = capture
    pages = "pages" in sys.argv
    if pages:
        from backend.main import Session, Registration, register, roles

        with Session(engine) as db:
            for i, role in enumerate(roles):
                register(
                    db,
                    Registration(
                        name=role + " Test",
                        email=f"test{i}@example.org",
                        branch="Test HQ",
                        role=role,
                        password="test-browser-only",
                    ),
                    first=i == 0,
                )
            db.commit()
    tls = {}
    if "enterprise" in sys.argv:
        from .local_https import certificate
        from .enterprise_fixture import guard, browser

        guard()
        k, c = certificate(Path(os.environ["CRM_PRIVATE_DIR"]))
        tls = dict(ssl_keyfile=str(k), ssl_certfile=str(c))
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host="127.0.0.1",
            port=int(os.environ["QA_UI_PORT"]) if os.environ.get("QA_UI_PORT") else (
                18767
                if tls
                else (
                    18777
                    if "laya-leave" in sys.argv
                    else (
                        18776
                        if "laya-employee" in sys.argv
                        else (
                            18775
                            if "laya-people" in sys.argv
                            else (
                                18774
                                if "laya-branding" in sys.argv
                                else (
                                    18773
                                    if "laya-menu" in sys.argv
                                    else (
                                        18772
                                        if "laya-commercial" in sys.argv
                                        else (
                                            18771
                                            if {
                                                "laya-workflows",
                                                "laya-approvals",
                                            }.intersection(sys.argv)
                                            else (
                                                18770
                                                if "laya-demo" in sys.argv
                                                else (
                                                    18768
                                                    if {
                                                        "demo",
                                                        "laya-demo",
                                                        "laya-workflows",
                                                        "laya-approvals",
                                                        "laya-commercial",
                                                    }.intersection(sys.argv)
                                                    else (
                                                        18769
                                                        if "roles" in sys.argv
                                                        else 18766
                                                    )
                                                )
                                            )
                                        )
                                    )
                                )
                            )
                        )
                    )
                )
            ),
            log_level="error",
            proxy_headers=False,
            **tls,
        )
    )
    thread = threading.Thread(target=server.run)
    thread.start()
    try:
        while not server.started:
            if not thread.is_alive():
                raise RuntimeError("Test server unavailable")
            time.sleep(0.1)
        if os.getenv("QA_SERVER_MANAGER")=="1" and "laya-demo" in sys.argv:
            subprocess.run(["node","tools/server-wizard.mjs"],check=True,
                env=dict(os.environ,TEST_PASS=laya_password))
            from backend.server_monitor import collect
            with Session(engine) as db:
                tenant=sql(db,"select id from laya_control.tenants where code='layatech-demo'").scalar_one()
                enter(db,tenant)
                actor=sql(db,"select id from employees where login_alias='assetmanager'").scalar_one()
                server_id=sql(db,"select id from records where asset->>'tag'='QA-SERVER'").scalar_one()
            with Session(engine) as db:
                assert collect(db,tenant,server_id,actor)
            with Session(engine) as db:
                assert not collect(db,tenant,server_id,actor)
            print("PASS synthetic monitoring worker and duplicate poll suppression")
            if os.getenv("DASHBOARD_SHOW")=="1":
                print("QA server demonstration ready",flush=True)
                thread.join()
        elif os.getenv("QA_NAV_TEAM")=="1" and "laya-demo" in sys.argv:
            assert os.getenv("QA_TEAM_ACTIVITY")=="1" and server.config.port==18812
            test_env=dict(os.environ, LAYA_DEMO_PASSWORD=laya_password, CHECK_WIDTHS="1")
            subprocess.run(["node","tools/navigation-browser.mjs","servicemanager"],env=test_env,check=True)
            subprocess.run(["node","tools/navigation-directory.mjs"],env=test_env,check=True)
            subprocess.run(["node","tools/team-browser.mjs"],env=test_env,check=True)
        elif os.getenv("DASHBOARD_SHOW")=="1" and "laya-demo" in sys.argv:
            print(f"Dashboard available on {server.config.port}",flush=True)
            thread.join()
        elif "laya-leave" in sys.argv:
            test_env = dict(
                os.environ,
                TEST_PASS=laya_password,
                LAYA_ORIGIN=f"http://127.0.0.1:{server.config.port}",
            )
            result = subprocess.run(
                ["node", "tools/employee-browser.mjs"], env=test_env
            )
            leave_result = subprocess.run(
                ["node", "tools/employee-leave-browser.mjs"], env=test_env
            )
            print(
                f"Employee leave demo at http://127.0.0.1:{server.config.port}/org/layatech-demo/login",
                flush=True,
            )
            if os.getenv("LAYA_EMPLOYEE_KEEP") == "1":
                thread.join()
            result.check_returncode()
            leave_result.check_returncode()
        elif "laya-employee" in sys.argv:
            result = subprocess.run(
                ["node", "tools/employee-browser.mjs"],
                env=dict(os.environ, TEST_PASS=laya_password),
            )
            print(
                "Employee demo at http://127.0.0.1:18776/org/layatech-demo/login",
                flush=True,
            )
            if os.getenv("LAYA_EMPLOYEE_KEEP") == "1":
                thread.join()
            result.check_returncode()
        elif "laya-people" in sys.argv:
            result = subprocess.run(
                ["node", "tools/people-browser.mjs"],
                env=dict(os.environ, TEST_PASS=laya_password),
            )
            print(
                "People demo available at http://127.0.0.1:18775/org/layatech-demo/login",
                flush=True,
            )
            if os.getenv("LAYA_PEOPLE_KEEP") == "1":
                thread.join()
            result.check_returncode()
        elif "laya-branding" in sys.argv:
            result = subprocess.run(
                ["node", "tools/branding-browser.mjs"],
                env=dict(os.environ, TEST_PASS=laya_password),
            )
            print(
                "Branding demo available at http://127.0.0.1:18774/org/layatech-demo/login",
                flush=True,
            )
            if os.getenv("LAYA_BRANDING_KEEP") == "1":
                thread.join()
            result.check_returncode()
        elif "laya-menu" in sys.argv:
            result = subprocess.run(
                ["node", "tools/menu-browser.mjs"],
                env=dict(os.environ, TEST_PASS=laya_password),
            )
            print(
                "Menu demo available at http://127.0.0.1:18773/org/layatech-demo/login",
                flush=True,
            )
            if os.getenv("LAYA_MENU_KEEP") == "1":
                thread.join()
            result.check_returncode()
        elif "laya-commercial" in sys.argv:
            result = subprocess.run(
                ["node", "tools/laya-approvals.mjs"],
                env=dict(
                    os.environ,
                    TEST_PASS=laya_password,
                    LAYA_ORIGIN="http://127.0.0.1:18772",
                    LAYA_COMMERCIAL_ONLY="1",
                ),
            )
            if os.getenv("LAYA_COMMERCIAL_RETEST") == "1":
                print("Commercial test server available for retest", flush=True)
                thread.join()
            result.check_returncode()
        elif "laya-approvals" in sys.argv:
            result = subprocess.run(
                ["node", "tools/laya-approvals.mjs"],
                env=dict(os.environ, TEST_PASS=laya_password),
            )
            if os.getenv("LAYA_WORKFLOW_SERVE") == "1":
                print(
                    "Approval demo available at http://127.0.0.1:18771/org/layatech-demo/login",
                    flush=True,
                )
                thread.join()
            result.check_returncode()
        elif "laya-workflows" in sys.argv:
            result = subprocess.run(
                ["node", "tools/laya-workflows.mjs"],
                env=dict(os.environ, TEST_PASS=laya_password),
            )
            if os.getenv("LAYA_WORKFLOW_SERVE") == "1":
                print(
                    "Workflow demo available at http://127.0.0.1:18771/org/layatech-demo/login",
                    flush=True,
                )
                thread.join()
            result.check_returncode()
        elif "laya-demo" in sys.argv:
            if os.getenv("LAYA_FINAL_CONFIG") == "1":
                for action in ("attendance", "passwords"):
                    subprocess.run(
                        [sys.executable, "-m", "tools.finalize_layatech_access", action, "layatech-demo"],
                        input=laya_password, text=True, check=True,
                    )
                result = subprocess.run(
                    ["node", "tools/final-config-browser.mjs"],
                    env=dict(os.environ, TEST_PASS=laya_password,
                             LAYA_ORIGIN=f"http://127.0.0.1:{server.config.port}"),
                )
                result.check_returncode()
                return_code = 0
            else:
                return_code = None
            print(
                f"Laya Tech demo at http://127.0.0.1:{server.config.port}/org/layatech-demo/login",
                flush=True,
            )
            if os.getenv("QA_QR_STUDIO") == "1":
                assert os.getenv("QA_ITSM") == "1" and server.config.port == 18831
                subprocess.run(["node", "tools/qr-studio.mjs"], check=True,
                               env=dict(os.environ,TEST_PASS=laya_password))
                return_code = 0
            if return_code is None:
                result = subprocess.run(
                    ["node", "tools/fullscreen-browser.mjs" if os.getenv("QA_FULLSCREEN")=="1" else "tools/laya-portals.mjs"],
                    env=dict(
                        os.environ, TEST_PASS=laya_password,
                        LAYA_ORIGIN=f"http://127.0.0.1:{server.config.port}",
                    ),
                )
                if result.returncode and os.getenv("LAYA_SHOW") == "1":
                    print("Demo remains available for browser retest", flush=True)
                    thread.join()
                result.check_returncode()
            if os.getenv("LAYA_DEMO_KEEP") == "1":
                thread.join()
        elif "demo" in sys.argv:
            print("Local disposable demo at http://localhost:18768", flush=True)
            demo.serve(pw)
        elif "labels" in sys.argv:
            subprocess.run(
                ["node", "tools/asset-browser.mjs"],
                check=True,
                env=dict(os.environ, TEST_PASS=pw),
            )
        elif "ops-ui" in sys.argv:
            subprocess.run(
                ["node", "tools/operations.mjs"],
                check=True,
                env=dict(os.environ, TEST_PASS=pw),
            )
        elif "roles" in sys.argv:
            import json

            accounts = {
                "Platform Super Admin": "platform@example.org",
                "Organization Admin": "admin@example.org",
                **{j: demo.label(j) for j in demo.JOBS},
            }
            env = {
                k: v
                for k, v in os.environ.items()
                if k
                not in (
                    "DATABASE_URL",
                    "CRM_BOOTSTRAP",
                    "QA_PASSWORD",
                    "CRM_ENCRYPTION_KEY",
                )
            }
            subprocess.run(
                ["node", "tools/role-pages.mjs"],
                check=True,
                env=dict(env, TEST_PASS=pw, TEST_ACCOUNTS=json.dumps(accounts)),
            )
        elif tls:
            browser()
        else:
            subprocess.run(
                [
                    "node",
                    "tools/pages.mjs" if pages else "tools/tenant.mjs",
                    *sys.argv[1:],
                ],
                check=True,
                env={k: v for k, v in os.environ.items() if k != "DATABASE_URL"},
            )
    finally:
        server.should_exit = True
        thread.join()
        engine.dispose()
finally:
    engine.dispose()
    with admin.connect() as c:
        c.execute(text("drop database " + name))
    admin.dispose()
