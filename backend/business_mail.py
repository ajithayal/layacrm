"""Delegated work-mail authorization. No user passwords and no activation-mail fallback."""

import base64
import hashlib
import json
import secrets
import time
from urllib.parse import urlencode
import httpx
from fastapi import Depends, Request
from fastapi.responses import FileResponse
from pydantic import SecretStr, Field
from . import delivery, hardware as hw, saas
from .main import app, database, current, log, digest
from .tenancy import check, sql, Strict
from .asset_flow import admin, policy, contact, qa

MS = "https://login.microsoftonline.com/organizations/oauth2/v2.0/"
SERVICES = {
    "Microsoft 365": (
        MS + "authorize",
        MS + "token",
        "offline_access User.Read Mail.Send",
        "https://graph.microsoft.com/v1.0/me?$select=mail,id",
    ),
    "Gmail": (
        "https://accounts.google.com/o/oauth2/v2/auth",
        "https://oauth2.googleapis.com/token",
        "openid email https://www.googleapis.com/auth/gmail.send",
        "https://openidconnect.googleapis.com/v1/userinfo",
    ),
}
REDIRECT = delivery.BASE.rstrip("/") + "/mail/callback"


class Client(Strict):
    provider: str
    clientId: str = Field(min_length=5, max_length=512)
    secret: SecretStr = Field(min_length=5, max_length=2048)


@app.put("/api/v1/governance/provider")
def register(data: Client, request: Request, u=Depends(current), db=Depends(database)):
    admin(db, u)
    check(
        data.provider in SERVICES
        and request.url.scheme == "https"
        and REDIRECT.startswith("https://")
        and not qa(db),
        "Use the configured HTTPS workspace.",
        409,
    )
    saas.lock(db, db.info["tenant"])
    hw.store(
        db,
        u,
        "business/client/" + data.provider,
        dict(
            id=data.clientId,
            secret=delivery.seal(data.secret.get_secret_value()),
            revision=secrets.token_hex(12),
        ),
    )
    log(db, u, "Mailbox application configured " + data.provider)
    db.commit()
    return {"ok": True}


class Connect(Strict):
    system: bool = False
    provider: str
    email: str = Field(max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def validate(db, u, provider, email):
    cfg = policy(db)
    check(
        not qa(db)
        and not cfg.simulation
        and REDIRECT.startswith("https://")
        and provider in contact(u, db)["providers"]
        and email.split("@")[-1] in cfg.domains.split(","),
        "Provider or work domain unavailable.",
        409,
    )
    client = hw.read(db, "business/client/" + provider)
    check(client, "Configure this application first.", 409)
    return client


@app.post("/api/v1/work-mail/connect")
def connect(data: Connect, request: Request, u=Depends(current), db=Depends(database)):
    check(request.url.scheme == "https")
    if data.system:
        admin(db, u)
    client = validate(db, u, data.provider, data.email.lower())
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    pending = dict(
        system=data.system,
        provider=data.provider,
        email=data.email.lower(),
        revision=client["revision"],
        verifier=verifier,
        state=state,
        session=digest(request.cookies["laya"]),
        expires=int(time.time()) + 600,
    )
    hw.store(
        db, u, f"business/start/{u.id}", {"sealed": delivery.seal(json.dumps(pending))}
    )
    db.commit()
    auth, _, scope, _ = SERVICES[data.provider]
    params = dict(
        client_id=client["id"],
        redirect_uri=REDIRECT,
        scope=scope,
        response_type="code",
        state=state,
        login_hint=data.email,
        code_challenge=challenge,
        code_challenge_method="S256",
        prompt="consent",
    )
    if data.provider == "Gmail":
        params["access_type"] = "offline"
    return {"url": auth + "?" + urlencode(params)}


@app.get("/mail/callback")
def landing():
    from .main import static_dir

    return FileResponse(
        static_dir / "index.html",
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )


class Code(Strict):
    state: str = Field(min_length=24, max_length=128)
    code: SecretStr = Field(min_length=1, max_length=8192)


def identity(provider, client, pending, code):
    _, token, _, who = SERVICES[provider]
    try:
        with httpx.Client(timeout=10, follow_redirects=False, trust_env=False) as conn:
            r = conn.post(
                token,
                data=dict(
                    client_id=client["id"],
                    client_secret=delivery.unseal(client["secret"]),
                    grant_type="authorization_code",
                    redirect_uri=REDIRECT,
                    code_verifier=pending["verifier"],
                    code=code,
                ),
            )
            r.raise_for_status()
            obj = r.json()
            profile = conn.get(
                who, headers={"Authorization": "Bearer " + obj["access_token"]}
            )
            profile.raise_for_status()
            info = profile.json()
            email = (
                info["mail"]
                if provider == "Microsoft 365"
                else info["email"] if info.get("email_verified") is True else None
            )
            check(
                email
                and email.lower() == pending["email"]
                and obj.get("refresh_token"),
                "Grant offline access with the same verified work mailbox.",
                409,
            )
            return delivery.seal(obj["refresh_token"])
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        check(False, "Provider authorization failed. Reconnect the mailbox.", 409)


@app.post("/api/v1/work-mail/complete")
def complete(data: Code, request: Request, u=Depends(current), db=Depends(database)):
    check(request.url.scheme == "https")
    key = f"business/start/{u.id}"
    row = sql(db, "select data from asset_store where key=:k", k=key).scalar()
    check(row, "Connection request expired.", 409)
    pending = json.loads(delivery.unseal(row["sealed"]))
    check(
        pending["expires"] > time.time()
        and secrets.compare_digest(pending["state"].encode(), data.state.encode())
        and pending["session"] == digest(request.cookies["laya"])
    )
    provider = pending["provider"]
    email = pending["email"]
    client = validate(db, u, provider, email)
    check(client["revision"] == pending["revision"])
    sealed = identity(provider, client, pending, data.code.get_secret_value())
    saas.lock(db, db.info["tenant"])
    check(hw.read(db, key) == row, "The connection request has been replaced.", 409)
    check(validate(db, u, provider, email)["revision"] == pending["revision"])
    system = pending.get("system", False)
    if system:
        admin(db, u)
    check(
        not sql(
            db,
            """select 1 from asset_store where key like 'business/contact/%' and key<>:k and data->>'email'=:email""",
            k="" if system else f"business/contact/{u.id}",
            email=email,
        ).first(),
        "That work address is already registered.",
        409,
    )
    if not system:
        check(
            email != (hw.read(db, "business/service") or {}).get("email"),
            "Use a personal work mailbox.",
            409,
        )
        p = contact(u, db)["profile"]
        p.update(email=email, provider=provider, simulated=False)
        hw.store(db, u, f"business/contact/{u.id}", p)
    hw.store(
        db,
        u,
        "business/service" if system else f"business/grant/{u.id}",
        dict(
            sealed=sealed, provider=provider, email=email, revision=client["revision"]
        ),
    )
    sql(db, "delete from asset_store where key=:k", k=key)
    log(
        db,
        u,
        ("Mailbox service connected " if system else "Mailbox connected ") + provider,
    )
    db.commit()
    return {"ok": True}


class Service(Strict):
    connect: bool


@app.post("/api/v1/governance/service")
def service_mailbox(data: Service, u=Depends(current), db=Depends(database)):
    admin(db, u)
    saas.lock(db, db.info["tenant"])
    if data.connect:
        cfg = policy(db)
        check(
            qa(db)
            and cfg.simulation
            and cfg.google
            and "example.org" in cfg.domains.split(","),
            "Enable Gmail test mode and the example.org domain on a disposable workspace.",
            409,
        )
        hw.store(
            db,
            u,
            "business/service",
            dict(provider="Gmail", simulated=True, email="service@example.org"),
        )
    else:
        sql(
            db,
            "delete from asset_store where key='business/service' or key=:k",
            k=f"business/start/{u.id}",
        )
    log(
        db,
        u,
        "Mailbox service simulated" if data.connect else "Mailbox service disconnected",
    )
    db.commit()
    return {"ok": True}
