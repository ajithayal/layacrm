"""Opt-in, read-only telemetry. No power command or scheduler dispatch."""
import json
import os
import time
from datetime import datetime, timezone
from uuid import UUID


def due(settings, cfg, last, now):
    if not settings.get("enabled") or settings.get("version") != cfg["version"]:
        return False
    if cfg["status"] not in ("Validated", "Dry-run Passed") or cfg["values"]["maintenance"]:
        return False
    if not last or last.get("version") != cfg["version"]:
        return True
    return (now - datetime.fromisoformat(last["time"])).total_seconds() >= settings["interval"]


def collect(db, tenant, rid, actor):
    from .main import Employee, tenancy, enterprise
    from . import server_manager as sm

    db.info["license"] = sm.saas.licensed(db, tenant)
    tenancy.enter(db, tenant)
    db.info["company"] = tenancy.settings(db)
    db.info["enabled"] = set(db.info["company"]["modules"]) & set(db.info["license"]["modules"])
    if not tenancy.sql(db, "select pg_try_advisory_xact_lock(hashtext(:name),:rid)",
                       name="telemetry/" + str(tenant), rid=rid).scalar():
        return False
    user = db.get(Employee, actor)
    if not user or not enterprise.active(db, actor):
        return False
    identity = sm.asset(db, user, rid)
    settings = sm.hardware.read(db, f"server-monitor/{rid}") or {}
    cfg = sm.load(db, rid)
    last = sm.hardware.read(db, f"server-last/{rid}")
    if cfg.get("identity") != identity or not due(settings, cfg, last, datetime.now(timezone.utc)):
        return False
    report = sm.observe(db, rid, cfg, "monitor")
    sm.saas.lock(db, db.info["tenant"])
    if (sm.asset(db, user, rid, True) != identity or sm.load(db, rid) != cfg
            or sm.hardware.read(db, f"server-monitor/{rid}") != settings):
        return False
    sm.record_sample(db, user, rid, cfg, report, "monitor")
    sm.hardware.store(db, user, f"server-last/{rid}", report)
    sm.asset_profiles.enforce_storage(db)
    db.commit()
    return True


def main():
    targets = json.loads(os.environ.get("LAYA_MONITOR_TARGETS") or "[]")
    if not targets:
        raise SystemExit("No monitoring targets authorized")
    from .main import engine, Session
    while True:
        for target in targets:
            try:
                with Session(engine) as db:
                    collect(db, UUID(target["tenant"]), int(target["asset"]), int(target["actor"]))
            except Exception:
                print("Monitoring cycle rejected or unavailable. Review authorization and adapter settings.", flush=True)
        time.sleep(10)


if __name__ == "__main__":
    main()
