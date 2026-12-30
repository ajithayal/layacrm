"""API for tenant-scoped server assets and read-only connection tests."""

from fastapi import Depends
from .main import app, current, database, Record, log
from . import hardware, saas, operations, asset_profiles, enterprise, delivery
from .tenancy import check, sql
from .server_config import Draft, FIELDS, STAGES, SECRETS, defaults, validate, retained


def asset(db, user, rid, write=False):
    row = db.get(Record, rid, with_for_update=write)
    check(row and row.kind == "IT assets", "Asset unavailable.", 404)
    owner = operations.require(db, user, row, "Edit", "Notes", "Value")
    hardware.guard(db, user, "Edit", owner=owner)
    if write:
        enterprise.guard_edit(db, row)
    data = sql(db, "select asset from records where id=:id", id=rid).scalar() or {}
    check(
        data.get("type") == "Server" and data.get("mode", "Device") == "Device",
        "Choose an individual server.",
        422,
    )
    return {k: data.get(k) or "" for k in ("tag", "serial", "model", "make")}


def load(db, rid):
    return hardware.read(db, f"server/{rid}") or dict(
        version=0, stage=1, values=defaults(), saved=[], status="Draft"
    )


def public(cfg, identity):
    result = {k: cfg[k] for k in ("version", "stage", "values", "saved", "status")}
    if cfg.get("identity") != identity:
        result["status"] = "Draft"
    elif "report" in cfg:
        result["report"] = cfg["report"]
    return dict(**result, identity=identity, fields=FIELDS, stages=STAGES, savedAt=cfg.get("savedAt"))


@app.get("/api/v1/assets/servers/{rid}")
def read_server(rid: int, user=Depends(current), db=Depends(database)):
    identity = asset(db, user, rid)
    return public(load(db, rid), identity)


@app.put("/api/v1/assets/servers/{rid}")
def save_server(rid: int, body: Draft, user=Depends(current), db=Depends(database)):
    check(db.info.get("tenant"))
    saas.lock(db, db.info["tenant"])
    identity = asset(db, user, rid, True)
    old = load(db, rid)
    check(
        body.version == old["version"],
        "Configuration changed. Reload this server.",
        409,
    )
    check(
        body.values.keys() <= defaults().keys() and body.secrets.keys() <= SECRETS,
        "Unknown setting.",
        422,
    )
    values = {**defaults(), **body.values}
    if values["idrac"] and sql(db, """
        select 1 from asset_store s join records r on s.key='server/'||r.id::text
        where r.id<>:rid and s.data->'values'->>'idrac'=:ip
        and not exists(select 1 from archived_records a where a.record=r.id)
        limit 1""", rid=rid, ip=values["idrac"]).scalar():
        return {"errors":{"idrac":"Management address already assigned in this workspace."}}
    keep = retained(old, values) if old.get("identity") == identity else set()
    saved = sorted(keep | body.secrets.keys())
    errors = validate(values, saved, body.finish)
    if body.finish and not identity["serial"].strip():
        errors["group"] = "Record a serial number in Asset Inventory first."
    if errors:
        return {"errors": errors}
    from .server_config import dependencies

    def lookup(peer):
        asset(db, user, peer)
        return load(db, peer)["values"]

    try:
        dependencies(rid, values, lookup)
    except ValueError:
        return {
            "errors": {"dependencies": "Remove circular or excessive dependencies."}
        }
    for key in set(old["saved"]) - set(saved):
        hardware.store(db, user, f"server-secret/{rid}/{key}", {})
    for key, secret in body.secrets.items():
        value = secret.get_secret_value()
        check(
            0 < len(value) <= 512 and "\n" not in value and "\r" not in value,
            "Invalid credential.",
            422,
        )
        hardware.store(
            db, user, f"server-secret/{rid}/{key}", {"sealed": delivery.seal(value)}
        )
    cfg = dict(
        values=values,
        saved=saved,
        identity=identity,
        stage=body.stage,
        savedAt=datetime.now(timezone.utc).isoformat(),
        version=body.version + 1,
        status="Configured" if body.finish else "Draft",
    )
    hardware.store(db, user, f"server/{rid}", cfg)
    asset_profiles.enforce_storage(db)
    log(db, user, f"Server #{rid} configuration revision {cfg['version']}")
    db.commit()
    return public(cfg, identity)


from fastapi import Request
from typing import Literal
from .tenancy import limit
from .server_probe import approved
from .server_validation import validate_server


@app.post("/api/v1/assets/servers/{rid}/check/{mode}")
def check_server(
    request: Request,
    rid: int,
    mode: Literal[
        "connect", "authenticate", "discover", "permissions", "all", "simulate"
    ],
    user=Depends(current),
    db=Depends(database),
):
    limit(request, "server-validation", 20)
    identity = asset(db, user, rid)
    cfg = load(db, rid)
    check(
        cfg.get("identity") == identity and cfg["status"] != "Draft",
        "Finish configuration first.",
        409,
    )
    if mode == "simulate":
        from datetime import datetime, timezone
        from .server_config import plan

        saas.lock(db, db.info["tenant"])
        check(
            asset(db, user, rid, True) == identity and load(db, rid) == cfg,
            "Reload this configuration.",
            409,
        )
        check(
            cfg["status"] in ("Validated", "Dry-run Passed"),
            "Run Test All Connections first.",
            409,
        )
        report = cfg["report"]
        age = datetime.now(timezone.utc) - datetime.fromisoformat(report["time"])
        check(
            0 <= age.total_seconds() <= 600,
            "Validation expired. Test all connections again.",
            409,
        )
        try:
            report["simulation"] = plan(cfg["values"], report["hardware"]["power"])
        except ValueError as e:
            check(False, str(e), 422)
        cfg["status"] = "Dry-run Passed"
        hardware.store(db, user, f"server/{rid}", cfg)
        log(db, user, f"Server #{rid} simulated shutdown and startup")
        db.commit()
        return public(cfg, identity)
    result = observe(db, rid, cfg, mode)
    saas.lock(db, db.info["tenant"])
    check(
        asset(db, user, rid, True) == identity
        and load(db, rid)["version"] == cfg["version"],
        "Configuration changed. Reload before testing.",
        409,
    )
    from .server_config import dependencies

    def peer_config(peer):
        target = asset(db, user, peer)
        related = load(db, peer)
        if related.get("identity") != target or related["status"] == "Draft":
            raise ValueError("Unconfigured dependency")
        return related["values"]

    if mode == "all":
        try:
            result["startupOrder"] = dependencies(rid, cfg["values"], peer_config)
            result["shutdownOrder"] = result["startupOrder"][::-1]
            state, hint = "PASS", ""
        except ValueError:
            state, hint = "FAIL", "Resolve unconfigured or circular dependencies."
        result["results"].append(
            dict(name="Dependency graph", status=state, guidance=hint, durationMs=0)
        )
    record_sample(db, user, rid, cfg, result, mode)
    cfg["report"] = result
    cfg["status"] = "Configured"
    # This status only unlocks a simulation. Notification delivery is a separate
    # gate that must not be inferred from connectivity or a successful dry run.
    if mode == "all" and all(
        x["status"] in ("PASS", "SKIPPED")
        for x in result["results"]
        if x["name"] != "Notifications"
    ):
        cfg["status"] = "Validated"
    hardware.store(db, user, f"server/{rid}", cfg)
    asset_profiles.enforce_storage(db)
    log(db, user, f"Server #{rid} read-only check {mode}")
    db.commit()
    return public(cfg, identity)


from .server_schedule import Schedule, occurrences
from datetime import datetime, timezone
from uuid import uuid4


def schedules(db, rid):
    return (
        sql(
            db,
            "select data from asset_store where key like :prefix order by changed desc",
            prefix=f"server-schedule/{rid}/%",
        )
        .scalars()
        .all()
    )


@app.get("/api/v1/assets/servers/{rid}/schedules")
def jobs(rid: int, user=Depends(current), db=Depends(database)):
    from . import access

    asset(db, user, rid)
    approve = "Approve" in access.summary(access.effective(db, user)).get(
        "IT assets", []
    )
    return [
        {
            "id": j["id"],
            "action": j["action"],
            "state": j["state"],
            "frequency": j["frequency"],
            "start": j["start"],
            "count": len(j["slots"]),
            "canApprove": j["actor"] != user.id and approve,
        }
        for j in schedules(db, rid)
    ]


@app.post("/api/v1/assets/servers/{rid}/schedules")
def propose(rid: int, body: Schedule, user=Depends(current), db=Depends(database)):
    saas.lock(db, db.info["tenant"])
    check(
        rid in body.targets and len(set(body.targets)) == len(body.targets),
        "Select distinct assets.",
        422,
    )
    try:
        slots = occurrences(body, datetime.now(timezone.utc))
    except (ValueError, ImportError, OverflowError):
        check(
            False,
            "Check window, exclusions, notice time and recurrence. Cron requires croniter.",
            422,
        )
    job = dict(
        body.model_dump(mode="json"),
        id=uuid4().hex,
        slots=slots,
        state="Pending",
        actor=user.id,
        versions={},
    )
    for target in sorted(body.targets):
        identity = asset(db, user, target, True)
        cfg = load(db, target)
        check(
            cfg.get("identity") == identity
            and cfg["status"] != "Draft"
            and cfg["values"]["role"] == "Workload",
            "Configure each workload first.",
            409,
        )
        if target == rid:
            check(cfg["version"] == body.version, "Configuration changed.", 409)
        job["versions"][str(target)] = cfg["version"]
        for other in schedules(db, target):
            if other["state"] != "Cancelled":
                check(
                    body.end <= datetime.fromisoformat(other["start"])
                    or body.start >= datetime.fromisoformat(other["end"]),
                    "Conflicting maintenance window.",
                    409,
                )
    for target in body.targets:
        hardware.store(db, user, f"server-schedule/{target}/{job['id']}", job)
    asset_profiles.enforce_storage(db)
    log(db, user, f"Proposed power simulation #{rid}")
    db.commit()
    return dict(slots=slots)


@app.post("/api/v1/assets/servers/{rid}/schedules/{job_id}/{action}")
def decide(
    rid: int,
    job_id: str,
    action: Literal["Approve", "Pause", "Resume", "Cancel"],
    user=Depends(current),
    db=Depends(database),
):
    saas.lock(db, db.info["tenant"])
    asset(db, user, rid, True)
    job = hardware.read(db, f"server-schedule/{rid}/{job_id}")
    check(job and rid in job["targets"], "Schedule unavailable.", 404)
    states = {
        "Approve": ("Pending", "Approved"),
        "Pause": ("Approved", "Paused"),
        "Resume": ("Paused", "Approved"),
    }
    check(
        job["state"] != "Cancelled"
        and (action == "Cancel" or job["state"] == states[action][0]),
        "State changed.",
        409,
    )
    for target in sorted(job["targets"]):
        identity = asset(db, user, target, True)
        if action != "Cancel":
            cfg = load(db, target)
            check(
                cfg.get("identity") == identity
                and cfg["version"] == job["versions"][str(target)],
                "Schedule is stale.",
                409,
            )
        if action in ("Approve", "Resume"):
            check(user.id != job["actor"], "An independent approver is required.")
            owner = operations.require(db, user, db.get(Record, target), "Approve")
            hardware.guard(db, user, "Approve", owner=owner)
    job["state"] = "Cancelled" if action == "Cancel" else states[action][1]
    for target in job["targets"]:
        hardware.store(db, user, f"server-schedule/{target}/{job_id}", job)
    log(db, user, f"{action} server simulation {job_id}")
    db.commit()
    return {"state": job["state"]}


from pydantic import BaseModel, Field


class FleetQuery(BaseModel):
    ids: list[int] = Field(max_length=50)


@app.post("/api/v1/assets/servers/overview/batch")
def fleet(body: FleetQuery, user=Depends(current), db=Depends(database)):
    # Render only stored observations. Loading the dashboard never probes a host.
    result = {}
    for rid in dict.fromkeys(body.ids):
        identity = asset(db, user, rid)
        cfg = public(load(db, rid), identity)
        values = cfg["values"]
        latest = hardware.read(db, f"server-last/{rid}") or {}
        monitor = hardware.read(db, f"server-monitor/{rid}") or {}
        report = cfg.get("report") or {}
        if (latest.get("version") == cfg["version"] and cfg["status"] != "Draft"
                and latest["time"] > report.get("time", "")):
            report = {**report, **latest}
        result[rid] = dict(
            monitor=monitor if monitor.get("version") == cfg["version"] else None,
            status=cfg["status"], version=cfg["version"], savedAt=cfg["savedAt"],
            values={k: values.get(k) for k in (
                "group","role","ip","idrac","os","transport","hostname","maintenance",
                "ups","upsIp","upsName","pdu","dependencies","warning","critical","recover",
                "runtime","stable","recovery","services","poll")},
            report=report or None,
            samples=hardware.read(db,f"server-samples/{rid}") or [],
            jobs=[{k:j[k] for k in ("id","action","state","frequency","start")}
                  for j in schedules(db,rid)],
        )
    return result


def observe(db, rid, cfg, mode):
    tenant = str(db.info["tenant"])

    def policy(channel, host, port):
        return approved(tenant, rid, channel, host, port)

    sealed = {
        key: hardware.read(db, f"server-secret/{rid}/{key}") for key in cfg["saved"]
    }

    def password(key):
        return delivery.unseal(sealed[key]["sealed"])

    from .server_ups import poll

    return validate_server(
        cfg,
        mode,
        policy,
        password,
        ups_probe=lambda: poll(cfg["values"], policy, password),
    )


def record_sample(db, user, rid, cfg, result, mode):
    # Keep recent numeric readings separate from credentials and editable drafts.
    key = f"server-samples/{rid}"
    samples = hardware.read(db, key) or []
    hw, os_info = result["hardware"], result["os"]
    temps = [x.get("ReadingCelsius") for x in hw.get("temperatures", [])]
    samples.append(dict(time=result["time"], version=cfg["version"],
                        cpu=os_info.get("cpu"), ram=os_info.get("ram"), disk=os_info.get("disk"),
                        temperature=max((n for n in temps if type(n) in (int,float)),default=None),
                        watts=hw.get("watts"), power=hw.get("power"), health=hw.get("health"),
                        mode=mode, failures=sum(x["status"]=="FAIL" for x in result["results"])))
    hardware.store(db,user,key,samples[-288:])


class MonitorSetting(BaseModel):
    version: int = Field(gt=0)
    enabled: bool
    interval: int = Field(ge=15, le=86400)


@app.put("/api/v1/assets/servers/{rid}/monitor")
def configure_monitor(rid: int, body: MonitorSetting, user=Depends(current), db=Depends(database)):
    saas.lock(db, db.info["tenant"])
    identity = asset(db, user, rid, True)
    cfg = load(db, rid)
    check(cfg["version"] == body.version, "Refresh this server.", 409)
    if body.enabled:
        check(cfg.get("identity") == identity and not cfg["values"]["maintenance"]
              and cfg["status"] in ("Validated","Dry-run Passed"),
              "Validate this revision outside maintenance first.", 409)
    hardware.store(db, user, f"server-monitor/{rid}", body.model_dump())
    log(db, user, f"Server #{rid} monitoring enabled={body.enabled}, interval={body.interval}s")
    db.commit()
    return body.model_dump()


class Scenario(BaseModel):
    version: int = Field(ge=0)
    charge: int = Field(ge=0, le=100)
    runtime: int = Field(ge=0, le=86400)
    duration: int = Field(ge=0, le=86400)
    margin: int = Field(ge=0, le=3600)
    recovered: int = Field(ge=0, le=100)
    stable: int = Field(ge=0, le=86400)


@app.post("/api/v1/assets/servers/{rid}/scenario")
def scenario(rid: int, body: Scenario, user=Depends(current), db=Depends(database)):
    """Evaluate an invented timeline in memory. Never authorize the result."""
    from .server_ups import sample, transition

    asset(db, user, rid)
    cfg = load(db, rid)
    check(cfg["version"] == body.version, "Reload before simulating.", 409)
    values = cfg["values"]
    state, event = transition(values, {}, sample("battery", body.runtime, body.charge), 0)
    online = sample("online", body.runtime, body.recovered)
    state, _ = transition(values, state, online, 1)
    _, restored = transition(values, state, online, 1 + body.stable)
    return dict(outage=event or "No threshold crossed",
                recovery=restored or "No recovery transition",
                remaining=body.runtime - body.duration - body.margin,
                protected=values["role"] != "Workload" or values["maintenance"])
