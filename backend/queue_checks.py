"""Offline business delivery checks for the isolated tenant integration suite."""

import base64
from email import message_from_bytes
import json
import httpx
from cryptography.fernet import Fernet
from unittest.mock import patch
from . import delivery, business_queue as queue


def check_delivery(test):
    test.assertFalse(queue.enabled())
    with patch.object(delivery, "cipher", return_value=Fernet(Fernet.generate_key())):
        for provider in ("Gmail", "Microsoft 365"):
            event = dict(
                sender="manager@example.org",
                recipient="employee@example.org",
                subject="QA approval",
                body="QA event only",
                attempts=1,
            )
            grant = dict(
                sealed=delivery.seal("old"), email=event["sender"], provider=provider
            )
            client = dict(id="qa", secret=delivery.seal("client"))
            requests = []

            def respond(req):
                if req.url.path.endswith("/token"):
                    return httpx.Response(
                        200,
                        json=dict(refresh_token="rotated", access_token="synthetic"),
                    )
                if req.method == "GET":
                    return httpx.Response(
                        200,
                        json=dict(
                            email_verified=True,
                            email=event["sender"],
                            mail=event["sender"],
                        ),
                    )
                requests.append(req)
                if mode == "uncertain":
                    raise httpx.ReadTimeout("ambiguous")
                return httpx.Response(mode, headers={"Retry-After": "90"})

            with httpx.Client(transport=httpx.MockTransport(respond)) as conn:
                mode = 429
                status, delay = queue.dispatch(conn, client, grant, event)
                test.assertEqual((status, delay), ("Rate limited", 90))
                test.assertEqual(delivery.unseal(grant["sealed"]), "rotated")
                queue.result(event, status, delay)
                test.assertEqual(event["status"], "Retry scheduled")
                mode = 202
                status, delay = queue.dispatch(conn, client, grant, event)
                test.assertEqual((status, delay), ("Accepted by provider", 0))
                body = json.loads(requests[-1].content)
                if provider == "Gmail":
                    msg = message_from_bytes(base64.urlsafe_b64decode(body["raw"]))
                    test.assertEqual(msg["To"], event["recipient"])
                    test.assertEqual(msg["From"], event["sender"])
                else:
                    test.assertEqual(
                        body["message"]["toRecipients"][0]["emailAddress"]["address"],
                        event["recipient"],
                    )
                mode = "uncertain"
                test.assertEqual(
                    queue.dispatch(conn, client, grant, event),
                    ("Delivery uncertain", 0),
                )
                event["attempts"] = 4
                queue.result(event, "Rate limited", 120)
                test.assertEqual(event["status"], "Retries exhausted")
                test.assertNotIn("due", event)
                grant["email"] = "other@example.org"
                test.assertEqual(
                    queue.dispatch(conn, client, grant, event),
                    ("Reconnect required", 0),
                )
                test.assertEqual(len(requests), 3)


def check_worker(test, uid):
    """Exercise durable claims and retry timing in the disposable two-tenant DB."""
    test.assertFalse(queue.enabled())
    key = "business/mail/isolated/approved"
    with queue.Session(queue.engine) as db:
        tenants = dict(queue.sql(db, "select slug,id from laya_control.tenants").all())
        tid = tenants["two"]
        queue.tenancy.enter(db, tid)
        user = db.get(queue.Employee, uid)
        queue.hw.store(db, user, "governance", dict(
            simulation=False, google=True, domains="example.org"
        ))
        queue.hw.store(db, user, f"business/contact/{uid}", dict(email="qa@example.org"))
        queue.hw.store(db, user, f"business/grant/{uid}", dict(
            provider="Gmail", email="qa@example.org", sealed="mock", revision=1
        ))
        queue.hw.store(db, user, "business/client/Gmail", dict(revision=1))
        queue.hw.store(db, user, key, dict(
            senderId=uid, recipientId=uid, sender="qa@example.org",
            recipient="qa@example.org", attempts=1, ref="isolated", status="Pending"
        ))
        db.commit()

    with patch.object(queue, "dispatch", side_effect=[
        ("Rate limited", 60), ("Accepted by provider", 0)
    ]) as send:
        test.assertFalse(queue.process(tenants["one"]))
        test.assertTrue(queue.process(tid))
        test.assertFalse(queue.process(tid))
        with queue.Session(queue.engine) as db:
            queue.tenancy.enter(db, tid)
            event = queue.hw.read(db, key)
            test.assertEqual(event["status"], "Retry scheduled")
            test.assertGreater(event["due"], 0)
            event["due"] = 0
            queue.hw.store(db, db.get(queue.Employee, uid), key, event)
            db.commit()
        test.assertTrue(queue.process(tid))
        test.assertFalse(queue.process(tid))
        test.assertEqual(send.call_count, 2)
        with queue.Session(queue.engine) as db:
            queue.tenancy.enter(db, tid)
            event = queue.hw.read(db, key)
            test.assertEqual(event["status"], "Accepted by provider")
            test.assertEqual(event["attempts"], 2)
            test.assertNotIn("due", event)
