"""Encrypted backups. Tenant recovery never restores credentials, routes or platform rights."""

import os, shutil, subprocess, json, uuid
from pathlib import Path
from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session
from .main import Base, engine
from .tenancy import check, sql, platform, Strict, enter, app
from .delivery import DATA, cipher, event
from .saas import org, lock, prefs


def pgtool(name):
    executable = shutil.which(name) or str(
        Path(os.getenv("QA_PG_BIN", r"C:\Program Files\PostgreSQL\19\bin"))
        / f"{name}.exe"
    )
    return executable


def dump():
    u = engine.url
    env = dict(
        os.environ,
        PGPASSWORD=u.password or "",
        PGUSER=u.username,
        PGHOST=u.host,
        PGPORT=str(u.port or 5432),
        PGDATABASE=u.database,
    )
    return subprocess.run(
        [pgtool("pg_dump"), "-Fc", "--no-owner"],
        env=env,
        capture_output=True,
        timeout=300,
        check=True,
    ).stdout


def path(id):
    return DATA / "backups" / (str(uuid.UUID(str(id))) + ".enc")


def tables():
    return [t.name for t in Base.metadata.sorted_tables if t.name != "sessions"] + [
        "company_info",
        "company_files",
        "mobile_grants",
        "punches",
        "mobile_reports",
        "record_sources",
        "operations",
        "asset_store",
        "asset_components",
    ]


def snapshot(tid):
    with Session(engine) as db:
        sql(db, "set transaction isolation level repeatable read")
        enter(db, tid)
        data = {
            k: sql(
                db, f"select coalesce(jsonb_agg(to_jsonb(r)),'[]') from {k} r"
            ).scalar()
            for k in tables()
        }
    return json.dumps(dict(tenant=str(tid), tables=data)).encode()


def backup(db, tid=None):
    if tid:
        org(db, tid)
    i = uuid.uuid4()
    try:
        raw = snapshot(tid) if tid else dump()
        data = cipher().encrypt(raw)
        dest = path(i)
        dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        dest.write_bytes(data)
        if cipher().decrypt(dest.read_bytes()) != raw:
            raise ValueError()
        state = "Encrypted"
    except Exception:
        state = "Failed"
        data = b""
    sql(
        db,
        "insert into laya_control.backups(id,tenant,size,status) values(:i,:t,:s,:r)",
        i=i,
        t=tid,
        s=len(data),
        r=state,
    )
    event(db, "Backup", tid, i, result=state)
    db.commit()
    check(state != "Failed", "Backup failed. Check storage and PostgreSQL tools.", 503)
    return dict(id=i, status=state)


@app.post("/api/v1/platform/backups")
def full(db=Depends(platform)):
    return backup(db)


@app.post("/api/v1/organizations/{id}/backup")
def tenant_backup(id: uuid.UUID, db=Depends(platform)):
    return backup(db, id)


def apply_snapshot(db, tid, raw):
    data = json.loads(raw)
    data['tables'].setdefault('asset_components',[])
    if 'asset_store' not in data['tables']:
        data['tables']['asset_store']=[]
    check(
        data["tenant"] == str(tid) and set(data["tables"]) == set(tables()),
        "Snapshot scope or schema mismatch.",
        409,
    )
    # Snapshots taken before migration 9 have no mobile report details.
    for report in data["tables"]["mobile_reports"]:
        report.setdefault("details", {})
    # Preserve current accounts, login policy, directory, access history and audit logs.
    keep = {
        "mobile_grants",
        "employees",
        "memberships",
        "access_changes",
        "access_profiles",
        "profile_assignments",
        "audit",
        "workspace_setup",
        "custom_departments",
        "org_units",
    }
    selected = [k for k in tables() if k not in keep]
    enter(db, tid)
    check(
        {r["id"] for r in data["tables"]["employees"]}
        == set(sql(db, "select id from employees").scalars()),
        "Account directory has changed. Use offline recovery.",
        409,
    )
    for table in reversed(selected):
        sql(db, f"delete from {table}")
    for table in selected:
        values = data["tables"][table]
        check(
            all(r["tenant_id"] == str(tid) for r in values),
            "Snapshot tenant mismatch.",
            409,
        )
        sql(
            db,
            f"insert into {table} select * from jsonb_populate_recordset(null::{table},cast(:v as jsonb))",
            v=json.dumps(values),
        )
    sql(db, "delete from sessions")
    sql(db, "reset role")
    sql(db, "set local search_path to public")


class Confirmation(Strict):
    confirm: str = ""


@app.post("/api/v1/platform/backups/{id}/{action}")
def recovery(id: uuid.UUID, action: str, data: Confirmation, db=Depends(platform)):
    row = sql(
        db, "select * from laya_control.backups where id=:i for update", i=id
    ).first()
    check(
        row
        and action in ["verify", "restore"]
        and row.status not in ["Failed", "Expired"],
        "Backup unavailable.",
        404,
    )
    tid = row.tenant
    if action == "restore":
        check(tid and row.verified, "Verify a tenant backup first.", 409)
        lock(db, tid)
        r = org(db, tid)
        check(
            r["lifecycle"] == "Suspended" and data.confirm == r["code"],
            "Suspend the organization and confirm its code.",
            409,
        )
    try:
        raw = cipher().decrypt(path(id).read_bytes())
        if tid:
            if action == "restore":
                apply_snapshot(db, tid, raw)
            else:
                with Session(engine) as test:
                    apply_snapshot(test, tid, raw)
                    test.rollback()
        else:
            subprocess.run(
                [pgtool("pg_restore"), "--list"],
                input=raw,
                capture_output=True,
                check=True,
                timeout=90,
            )
        sql(
            db,
            "update laya_control.backups set verified=now(),status='Verified' where id=:i",
            i=id,
        )
        event(db, "Backup " + action, tid, id)
        db.commit()
    except Exception:
        db.rollback()
        event(db, "Backup " + action, tid, id, result="Failed")
        db.commit()
        raise HTTPException(
            409,
            "Recovery failed. Check schema, account directory and archive integrity.",
        )
    return {"ok": True}


def scheduled():
    with Session(engine) as db:
        cfg = prefs(db)
        if not cfg["schedule"]:
            return
        if not sql(db, "select pg_try_advisory_xact_lock(739125030)").scalar():
            return
        if sql(
            db,
            "select 1 from laya_control.backups where tenant is null and created::date=current_date",
        ).first():
            return
        backup(db)
        for row in sql(
            db,
            "select id from laya_control.backups where status!='Expired' and created<now()-make_interval(days=>:n)",
            n=cfg["retention"],
        ):
            path(row.id).unlink(missing_ok=True)
            sql(
                db,
                "update laya_control.backups set status='Expired' where id=:i",
                i=row.id,
            )
        db.commit()
