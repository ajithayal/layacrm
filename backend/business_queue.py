"""Business events only. Explicit opt-in, no delivery in test databases."""

import os
import time
import base64
import logging
from email.message import EmailMessage
from email import policy as mime_policy
from sqlalchemy.orm import Session
from fastapi import HTTPException
from cryptography.fernet import InvalidToken
import httpx

from . import hardware as hw, delivery, enterprise, saas, tenancy
from .asset_flow import policy
from .business_mail import SERVICES, REDIRECT
from .main import engine, Employee, log
from .tenancy import sql


def enabled():
    return (
        os.getenv("CRM_BUSINESS_MAIL") == "enabled"
        and REDIRECT.startswith("https://")
        and not os.getenv("CRM_QA_MAIL")
        and not (engine.url.database or "").startswith(("qa_", "test_"))
    )


def request_data(provider, event):
    if provider == "Microsoft 365":
        return "https://graph.microsoft.com/v1.0/me/sendMail", {
            "message": {
                "subject": event["subject"],
                "body": {"contentType": "Text", "content": event["body"]},
                "toRecipients": [{"emailAddress": {"address": event["recipient"]}}],
            }
        }
    if provider != "Gmail":
        raise ValueError("Unsupported provider")
    msg = EmailMessage(policy=mime_policy.SMTP)
    msg["From"] = event["sender"]
    msg["To"] = event["recipient"]
    msg["Subject"] = event["subject"]
    msg.set_content(event["body"])
    return "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        "raw": base64.urlsafe_b64encode(msg.as_bytes()).decode()
    }


def refresh(conn, provider, client, grant):
    _, token, _, who = SERVICES[provider]
    res = conn.post(
        token,
        data={
            "client_id": client["id"],
            "client_secret": delivery.unseal(client["secret"]),
            "grant_type": "refresh_token",
            "refresh_token": delivery.unseal(grant["sealed"]),
        },
    )
    res.raise_for_status()
    data = res.json()
    if data.get("refresh_token"):
        grant["sealed"] = delivery.seal(data["refresh_token"])
    headers = {"Authorization": "Bearer " + data["access_token"]}
    profile = conn.get(who, headers=headers)
    profile.raise_for_status()
    info = profile.json()
    email = (
        info.get("mail")
        if provider == "Microsoft 365"
        else info.get("email") if info.get("email_verified") is True else None
    )
    if not email or email.lower() != grant["email"]:
        raise ValueError("Sender changed")
    return headers


def dispatch(conn, client, grant, event):
    # Retrying an ambiguous POST could duplicate a delivered message.
    submitting = False
    try:
        url, body = request_data(grant["provider"], event)
        headers = refresh(conn, grant["provider"], client, grant)
        submitting = True
        reply = conn.post(url, headers=headers, json=body)
        if reply.is_success:
            return "Accepted by provider", 0
        if reply.status_code == 429:
            delay = reply.headers.get("Retry-After", "")
            return "Rate limited", (
                min(int(delay), 86400) if delay.isdecimal() and len(delay) < 9 else 120
            )
        if reply.status_code in (401, 403):
            return "Reconnect required", 0
        return (
            "Delivery uncertain" if reply.status_code >= 500 else "Provider rejected"
        ), 0
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 429 or exc.response.status_code >= 500:
            return "Provider unavailable", 60
        return "Reconnect required", 0
    except httpx.RequestError:
        return ("Delivery uncertain", 0) if submitting else ("Provider unavailable", 60)
    except (InvalidToken, ValueError, TypeError, KeyError):
        return "Reconnect required", 0


def result(event, status, delay):
    event.update(status=status, reason=status)
    event.pop("due", None)
    if delay and event["attempts"] < 4:
        event.update(
            status="Retry scheduled",
            due=int(time.time()) + max(delay, 60 * 2 ** (event["attempts"] - 1)),
        )
    elif delay:
        event.update(status="Retries exhausted")
    return event


def source(db, event):
    cfg = policy(db)
    system = event.get("senderId") is None
    recipient = event["recipientId"]
    target = hw.read(db, f"business/contact/{recipient}") or {}
    sender = event.get("senderId")
    key = "business/service" if system else f"business/grant/{sender}"
    grant = hw.read(db, key) or {}
    provider = grant.get("provider")
    client = (
        hw.read(db, "business/client/" + provider) if provider in SERVICES else None
    )
    if (
        cfg.simulation
        or not (cfg.issueNotifications if system else cfg.events)
        or not target.get("issueNotifications" if system else "notifications", True)
    ):
        return "Disabled", None
    if (
        not db.get(Employee, recipient)
        or not enterprise.active(db, recipient)
        or (
            not system
            and (not db.get(Employee, sender) or not enterprise.active(db, sender))
        )
    ):
        return "Account unavailable", None
    if not grant.get("sealed"):
        return "Disconnected", None
    if not client or client["revision"] != grant["revision"]:
        return "Reconnect required", None
    if (
        target.get("email") != event["recipient"]
        or target.get("simulated")
        or grant.get("email") != event["sender"]
        or not {"Gmail": cfg.google, "Microsoft 365": cfg.microsoft}.get(provider)
        or any(
            event[k].split("@")[-1] not in cfg.domains.split(",")
            for k in ("sender", "recipient")
        )
    ):
        return "Policy blocked", None
    return "", (key, client, grant)


def claim(db):
    return sql(
        db,
        """select key,data,actor from asset_store where key like 'business/mail/%' and
         (data->>'status'='Pending' or (data->>'status'='Retry scheduled' and (data->>'due')::bigint<=extract(epoch from now()))
         or (data->>'status'='Processing' and changed<now()-interval '10 minutes'))
         order by changed limit 1 for update skip locked""",
    ).first()


def process(tid):
    with Session(engine) as db:
        lic = saas.licensed(db, tid)
        tenancy.enter(db, tid)
        row = claim(db)
        if not row:
            return False
        event = row.data
        actor = db.get(Employee, row.actor)
        if not actor:
            return False
        if event["status"] == "Processing":
            result(event, "Delivery uncertain", 0)
            hw.store(db, actor, row.key, event)
            log(db, actor, "Mailbox delivery uncertain " + event["ref"])
            db.commit()
            return True
        if event["status"] == "Retry scheduled":
            event["attempts"] += 1
        event.update(status="Processing")
        key = row.key
        hw.store(db, actor, key, event)
        db.commit()
    # A durable claim survives a process crash. The next worker never resends it blindly.
    with Session(engine) as db:
        lic = saas.licensed(db, tid)
        tenancy.enter(db, tid)
        row = sql(
            db, "select data,actor from asset_store where key=:key for update", key=key
        ).one()
        event = row.data
        if event["status"] != "Processing":
            return False
        actor = db.get(Employee, row.actor)
        status, values = source(db, event)
        delay = 0
        if (
            "IT assets" not in lic["modules"]
            or "IT assets" not in tenancy.settings(db)["modules"]
            or "View" in lic["restrictions"]
        ):
            status = "Policy blocked"
        if not status:
            grant_key, client, grant = values
            locked = sql(
                db, "select data from asset_store where key=:k for update", k=grant_key
            ).scalar()
            if locked != grant:
                status = "Reconnect required"
            else:
                with httpx.Client(
                    timeout=8, follow_redirects=False, trust_env=False
                ) as conn:
                    status, delay = dispatch(conn, client, grant, event)
                if locked != grant:
                    hw.store(db, actor, grant_key, grant)
        result(event, status, delay)
        hw.store(db, actor, key, event)
        log(db, actor, "Mailbox " + event["status"] + " " + event["ref"])
        db.commit()
        return True


def work():
    while not delivery.stop.is_set():
        busy = False
        try:
            if not enabled():
                return
            with Session(engine) as db:
                tenants = (
                    sql(db, "select id from laya_control.tenants where status='Active'")
                    .scalars()
                    .all()
                )
            for tid in tenants:
                if delivery.stop.is_set():
                    return
                try:
                    busy = process(tid) or busy
                except HTTPException:
                    continue
                except Exception:
                    logging.error(
                        "Business notification queue paused for one workspace."
                    )
        except Exception:
            logging.error("Business notification queue unavailable.")
        delivery.stop.wait(1 if busy else 15)
