"""Encrypted mail outbox, configuration and background processor."""

import html, json, os, secrets, smtplib, ssl, uuid, threading, time, logging
from pathlib import Path
from email.message import EmailMessage
from cryptography.fernet import Fernet
from fastapi import Depends, Request
from pydantic import SecretStr
from sqlalchemy.orm import Session
from .main import app, engine, ROOT
from .tenancy import platform, sql, check, limit, Strict, ENABLED

_identities = ROOT / ".local" / "crm-identities.json"
SENDER = os.getenv("CRM_MAIL_SENDER") or (
    json.loads(_identities.read_text(encoding="utf8"))["sender"]
    if _identities.is_file()
    else ""
)
FROM = "Application Administration"
DATA = Path(os.getenv("CRM_PRIVATE_DIR", str(ROOT / ".local" / "private")))
BASE = os.getenv("CRM_PUBLIC_URL", "http://127.0.0.1:8010").rstrip("/")


def cipher():
    key = os.getenv("CRM_ENCRYPTION_KEY")
    if not key:
        DATA.mkdir(parents=True, mode=0o700, exist_ok=True)
        file = DATA / "service.key"
        if not file.exists():
            tmp = DATA / str(uuid.uuid4())
            with os.fdopen(
                os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb"
            ) as f:
                f.write(Fernet.generate_key())
            try:
                os.link(tmp, file)
            except FileExistsError:
                pass
            finally:
                tmp.unlink()
        key = file.read_bytes()
    return Fernet(key)


def seal(value):
    return cipher().encrypt(value.encode()).decode()


def unseal(value):
    return cipher().decrypt(value.encode()).decode()


def event(
    db, action, tenant=None, resource="", summary="", result="Success", actor=None
):
    sql(
        db,
        """insert into laya_control.activity(tenant,actor,action,resource,ip,request_id,result,summary)
       values(:t,:a,:v,:r,:ip,:q,:s,:m)""",
        t=tenant,
        a=actor or db.info.get("actor", "worker"),
        v=action,
        r=str(resource),
        ip=db.info.get("ip"),
        q=db.info.get("request_id", str(uuid.uuid4())),
        s=result,
        m=summary,
    )


def enabled(db):
    return bool(
        sql(
            db, "select enabled and secret is not null from laya_control.mail_service"
        ).scalar()
    )


def enqueue(
    db,
    kind,
    to,
    subject,
    body,
    tenant=None,
    key=None,
    token=None,
    link="",
    button="Open workspace",
):
    state = "Queued" if enabled(db) else "Pending"
    data = seal(
        json.dumps(dict(to=to, subject=subject, body=body, link=link, button=button))
    )
    return sql(
        db,
        """insert into laya_control.outbox(tenant,kind,dedup,payload,token_hash,state)
      values(:t,:k,:d,:p,:h,:s) on conflict(dedup) do nothing returning id""",
        t=tenant,
        k=kind,
        d=key or str(uuid.uuid4()),
        p=data,
        h=token,
        s=state,
    ).scalar()


def template(data, job):
    msg = EmailMessage()
    msg["From"] = f"{FROM} <{SENDER}>"
    msg["To"] = data["to"]
    msg["Subject"] = " ".join(data["subject"].splitlines())
    msg["Message-ID"] = f"<{job}@gmail.com>"
    link = data["link"]
    footer = "For help, contact your platform administrator.\nApplication Administration Team"
    msg.set_content(data["body"] + "\n" + link + "\n\n" + footer)
    btn = (
        '<a style="display:inline-block;background:#e41f07;color:white;padding:13px 20px;border-radius:6px;text-decoration:none" href="'
        + html.escape(link)
        + '">'
        + html.escape(data["button"])
        + "</a>"
        if link
        else ""
    )
    msg.add_alternative(
        '<html><body style="font:15px/1.6 Arial;color:#202635;background:#f6f7fa;padding:18px"><div style="max-width:580px;margin:auto;padding:24px;background:white;border-top:4px solid #e41f07"><strong style="font-size:21px;color:#df321b">❖ LAYA CRM</strong><p>'
        + html.escape(data["body"]).replace("\n", "<br>")
        + "</p>"
        + btn
        + '<p style="color:#666">'
        + footer.replace("\n", "<br>")
        + "</p></div></body></html>",
        subtype="html",
    )
    return msg


def smtp(password, message=None):
    with smtplib.SMTP("smtp.gmail.com", 587, timeout=12) as server:
        server.ehlo()
        server.starttls(context=ssl.create_default_context())
        server.ehlo()
        if not SENDER:
            raise ValueError("Configure CRM_MAIL_SENDER first.")
        server.login(SENDER, password)
        if message is not None:
            if server.send_message(message):
                raise smtplib.SMTPException()


def failure(exc):
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return "Authentication failed"
    if isinstance(exc, smtplib.SMTPRecipientsRefused):
        return "Recipient refused"
    if isinstance(exc, TimeoutError):
        return "Connection timed out"
    return "Service unavailable"


class Credential(Strict):
    password: SecretStr | None = None


class Toggle(Strict):
    enabled: bool


def password(data):
    value = "".join(data.password.get_secret_value().split()) if data.password else ""
    check(
        len(value) == 16 and value.isascii() and value.isalnum(),
        "Enter your 16-character Gmail App Password.",
        422,
    )
    return value


def tls(r):
    check(
        r.url.scheme == "https",
        "Open the secure HTTPS console to configure email.",
        403,
    )


@app.get("/api/v1/email/configuration/status")
def status(db=Depends(platform)):
    return dict(
        sql(
            db,
            """select secret is not null as configured,enabled,tested,result,last_sent,heartbeat
                        from laya_control.mail_service""",
        )
        .mappings()
        .one()
    )


@app.put("/api/v1/email/configuration/password")
def save_password(data: Credential, request: Request, db=Depends(platform)):
    tls(request)
    sql(
        db,
        "update laya_control.mail_service set secret=:s,enabled=true,updated=now(),tested=null,result=null",
        s=seal(password(data)),
    )
    event(db, "Mail password updated")
    db.commit()
    return status(db)


@app.put("/api/v1/email/configuration/service")
def service(data: Toggle, request: Request, db=Depends(platform)):
    tls(request)
    check(
        not data.enabled or status(db)["configured"], "Save a mail password first.", 409
    )
    sql(db, "update laya_control.mail_service set enabled=:v", v=data.enabled)
    event(db, "Mail service enabled" if data.enabled else "Mail service disabled")
    db.commit()
    return status(db)


@app.post("/api/v1/email/test-connection")
def test_connection(data: Credential, request: Request, db=Depends(platform)):
    tls(request)
    limit(request, "smtp", 5)
    saved = sql(db, "select secret from laya_control.mail_service").scalar()
    value = password(data) if data.password else None
    check(value or saved, "Mail password required.", 409)
    try:
        smtp(value or unseal(saved))
        result = "Connected"
    except Exception as exc:
        result = failure(exc)
    sql(db, "update laya_control.mail_service set tested=now(), result=:r", r=result)
    event(db, "Mail connection test", result=result)
    db.commit()
    return status(db)


@app.post("/api/v1/email/send-test")
def test_email(request: Request, db=Depends(platform)):
    tls(request)
    limit(request, "testmail", 5)
    check(enabled(db), "Configure and enable email first.", 409)
    job = enqueue(
        db,
        "Test",
        SENDER,
        "LAYA CRM test email",
        "This is a connection test from your platform administration console.",
    )
    event(db, "Test email queued", resource=job)
    db.commit()
    return {"id": job}


@app.get("/api/v1/email/queue")
def queue(db=Depends(platform)):
    return [
        dict(r)
        for r in sql(
            db,
            """select o.id,t.code,o.kind,o.state,o.attempts,o.due,o.created,o.sent,o.reason
      from laya_control.outbox o left join laya_control.tenants t on o.tenant=t.id order by o.id desc limit 500""",
        ).mappings()
    ]


@app.get("/api/v1/email/history")
def history(db=Depends(platform)):
    return [
        dict(r)
        for r in sql(
            db, "select * from laya_control.delivery order by id desc limit 500"
        ).mappings()
    ]


@app.post("/api/v1/email/queue/{id}/retry")
def retry(id: int, db=Depends(platform)):
    check(enabled(db), "Configure and enable email first.", 409)
    row = sql(
        db,
        """update laya_control.outbox set state='Queued',due=now(),attempts=0,reason=null where id=:id
        and state in ('Failed','Retrying','Pending') and payload is not null returning tenant""",
        id=id,
    ).first()
    check(row, "Message cannot be retried.", 409)
    event(db, "Manual email retry", row.tenant, id)
    db.commit()
    return {"ok": True}


def deliver_one():
    with Session(engine) as db:
        secret = sql(
            db, "select secret from laya_control.mail_service where enabled"
        ).scalar()
        if not secret:
            return False
        row = sql(
            db,
            """select * from laya_control.outbox where state in ('Pending','Queued','Retrying')
             and due<=now() order by due,id limit 1 for update skip locked""",
        ).first()
        if not row:
            return False
        if row.kind == "Invitation" and (
            not row.dedup.startswith("registration/")
            or not sql(
                db,
                """select 1 from laya_control.jobs where 'registration/'||tracking::text=:k
           and tenant is null and expires>extract(epoch from now())""",
                k=row.dedup,
            ).first()
        ):
            sql(
                db,
                "update laya_control.outbox set state='Cancelled',payload=null where id=:i",
                i=row.id,
            )
            db.commit()
            return True
        if (
            row.token_hash
            and not sql(
                db,
                """select 1 from laya_control.codes where hash=:h
            and expires>now() and revoked is null and used is null""",
                h=row.token_hash,
            ).scalar()
        ):
            sql(
                db,
                "update laya_control.outbox set state='Cancelled',payload=null where id=:i",
                i=row.id,
            )
            db.commit()
            return True
        sql(
            db,
            "update laya_control.outbox set state='Processing',attempts=attempts+1,due=now()+interval '10 minutes' where id=:i",
            i=row.id,
        )
        db.commit()
        # Claim in a short transaction. Never automatically resend an ambiguous SMTP handoff after a crash.
        reason = None
        try:
            msg = template(
                json.loads(unseal(row.payload)),
                uuid.uuid5(uuid.NAMESPACE_URL, row.dedup),
            )
            smtp(unseal(secret), msg)
            state = "Sent"
        except Exception as exc:
            reason = failure(exc)
            state = (
                "Failed"
                if row.attempts >= 4 or reason == "Recipient refused"
                else "Retrying"
            )
        sql(
            db,
            """update laya_control.outbox set state=:s,reason=:r,due=now()+make_interval(secs=>:delay),
         sent=case when :s='Sent' then now() end,payload=case when :s='Sent' then null else payload end
         where id=:i and state='Processing'""",
            s=state,
            r=reason,
            delay=60 * (2**row.attempts),
            i=row.id,
        )
        if state == "Sent":
            sql(
                db,
                "update laya_control.mail_service set last_sent=now(),result='Connected'",
            )
        if reason == "Authentication failed":
            sql(
                db,
                "update laya_control.mail_service set result='Authentication failed'",
            )
        sql(
            db,
            "insert into laya_control.delivery(job,result,reason) values(:i,:s,:r)",
            i=row.id,
            s=state,
            r=reason,
        )
        event(db, "Email " + row.kind, row.tenant, row.id, reason or "", state)
        db.commit()
        return True


def reminders(db):
    if not sql(
        db, "select (settings->>'reminders')::boolean from laya_control.preferences"
    ).scalar():
        return
    for r in sql(
        db,
        """select t.id,t.name,t.code,l.ends,l.ends-current_date as days,e.email,l.kind
        from laya_control.tenants t join laya_control.licenses l on t.id=l.tenant
        join laya_shared.company_info c on c.tenant_id=t.id and c.revision=1
        join laya_shared.employees e on e.id=c.admin_id and e.tenant_id=t.id
        where t.status='Active' and l.state='Active' and l.ends-current_date in (30,15,7,3,1,0,-1)""",
    ):
        kind = "Trial" if r.kind == "Trial" else "License"
        label = kind + (" expired" if r.days < 0 else " expiry reminder")
        enqueue(
            db,
            label,
            r.email,
            label + " · " + r.name,
            f"{r.name} ({r.code})\n{kind} expiry date {r.ends}. Contact your platform administrator for renewal.",
            r.id,
            f"{r.id}/{r.ends}/{r.days}",
        )


stop = threading.Event()


def work():
    next_run = 0
    while not stop.is_set():
        try:
            if time.monotonic() >= next_run:
                with Session(engine) as db:
                    sql(db, "update laya_control.mail_service set heartbeat=now()")
                    sql(
                        db,
                        """update laya_control.outbox set state='Failed',reason='Delivery uncertain. Verify before retry.'
                           where state='Processing' and due<now()""",
                    )
                    sql(
                        db,
                        """update laya_control.outbox set state='Cancelled',payload=null where state not in ('Sent','Cancelled','Processing')
                     and token_hash in (select hash from laya_control.codes where used is not null or revoked is not null or expires<=now())""",
                    )
                    reminders(db)
                    db.commit()
                next_run = time.monotonic() + 60
                from .recovery import scheduled

                scheduled()
            if deliver_one():
                continue
        except Exception:
            logging.error(
                "Platform maintenance failed. Check database and private storage availability."
            )
        stop.wait(5)


if ENABLED:

    def start():
        stop.clear()
        app.state.processor = threading.Thread(target=work, daemon=True)
        app.state.processor.start()
        from . import business_queue

        if business_queue.enabled():
            app.state.business_mail = threading.Thread(
                target=business_queue.work, daemon=True
            )
            app.state.business_mail.start()

    def shutdown():
        stop.set()
        app.state.processor.join(timeout=15)
        if getattr(app.state, "business_mail", None):
            app.state.business_mail.join(timeout=30)
