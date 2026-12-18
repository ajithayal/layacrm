"""Exercise authoritative workflow transitions on a disposable two-tenant database."""

from .enterprise_fixture import client, call, guard
from .demo import label
import uuid
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor


def run(pw, platform, tenants):
    guard()

    def login(job, code="cedar"):
        c = client()
        call(c, "company-login", dict(workspace=code, email=label(job), password=pw))
        return c

    boss = login("Organization Owner")
    other = login("Organization Owner", "ocean")
    customer = login("Customer")
    employee = login("Employee")
    auditor = login("Auditor")
    owner = call(boss, "workspace")["user"]["id"]

    def create(kind, stage):
        return call(
            boss,
            "records",
            dict(kind=kind, stage=stage, title="QA " + kind, owner=owner, amount=1200),
        )["id"]

    def post(r, a, v, c=boss, status=200, key=None, ref="Sample", **data):
        k = str(key or uuid.uuid4())
        call(
            c,
            ("portal/ticket/" if c == customer else "operations/") + str(r),
            dict(request=k, action=a, version=v, ref=ref, **data),
            status,
        )
        return k

    def view(r):
        return call(boss, "operations/" + str(r))

    base = dict(kind="IT assets", owner=owner, title="Store", stage="Balance")
    balance = dict(
        group="Office", type="Laptop", mode="Balance", stock=3, live=4, faulty=1
    )
    balance_id = call(boss, "records", dict(base, asset=balance))["id"]
    call(boss, "records", dict(base, asset=dict(balance, faulty=4)), 422)
    call(boss, "records", dict(base, asset=dict(balance, password="discard")), 422)
    call(auditor, "records", dict(base, asset=balance), 403)
    call(boss, "records/" + str(balance_id), dict(base, version=1), 422, method="PUT")
    detail = dict(
        group="Office",
        type="Laptop",
        tag="TEST-012",
        serial="XYZ",
        comments="Test only",
    )
    unit = dict(base, title="Device", stage="Stock fault", asset=detail)
    draw = dict(record=balance_id, version=1, bucket="faulty")
    first = call(boss, "records", dict(unit, draw=draw))["id"]
    call(other, "assets/" + str(first), status=404)
    call(customer, "assets/" + str(first), status=403)
    call(auditor, "assets/config", {}, 403, method="PUT")
    job = dict(
        id=str(uuid.uuid4()), ids=[first], copies=1, printer="Browser", paper="Label"
    )
    assert call(boss, "assets/jobs/create", job)["status"] == "Pending"
    call(boss, "assets/jobs/create", job, 409)
    endpoint = "assets/jobs/" + job["id"]
    call(other, endpoint, dict(status="Printed"), 403)
    call(boss, endpoint, dict(status="Failed"))
    call(boss, endpoint, dict(status="Printed"), 409)
    print(
        "PASS asset isolation, configuration permissions and print job replay checks",
        flush=True,
    )
    call(boss, "records", dict(unit, draw=draw), 409)
    call(
        boss,
        "records",
        dict(
            unit,
            asset=dict(detail, serial="xyz", tag="OTHER"),
            draw=dict(draw, version=2, bucket="live"),
        ),
        409,
    )
    call(
        boss,
        "records",
        dict(unit, asset=dict(detail, serial="NEW", tag="test-012")),
        409,
    )
    call(
        boss,
        "records/" + str(first),
        dict(unit, stage="Assigned", version=1),
        method="PUT",
    )
    call(boss, "records/" + str(first), dict(unit, version=1), 409, method="PUT")
    byid = {r["id"]: r for r in call(boss, "workspace")["records"]}
    assert (
        byid[balance_id]["asset"]["stock"] == 2
        and byid[balance_id]["asset"]["faulty"] == 0
    )
    assert byid[balance_id]["asset"]["live"] == 4 and byid[first]["stage"] == "Assigned"
    assert not any("asset" in r for r in call(customer, "workspace")["records"])
    assert not any(r["id"] == first for r in call(other, "workspace")["records"])
    call(other, "records", dict(unit, owner=call(other, "workspace")["user"]["id"]))
    import io, openpyxl

    csv = boss.get("/api/v1/export/IT%20assets").text
    assert "Asset Serial No." in csv and "TEST-012" in csv and "Password" not in csv
    xlsx = boss.get("/api/v1/export/IT%20assets?excel=true")
    book = openpyxl.load_workbook(io.BytesIO(xlsx.content))
    assert "Asset ID" in next(book.active.values)
    assert ("Equipment", "Office", "Laptop", 7, 5, 2, 0, 0, 0) in list(
        book["Summary"].values
    )
    print(
        "PASS asset itemization, fault counts, permissions, tenant uniqueness, stale edits, duplicate rollback, CSV and Excel",
        flush=True,
    )
    inv = create("Inventory", "Available")
    s = dict(site="HQ", serial="A1", units=1)
    k = post(inv, "Receive", 1, amount=155, **s)
    post(inv, "Receive", 1, amount=155, key=k, **s)
    post(inv, "Receive", 2, amount=155, status=409, **s)
    post(inv, "Transfer", 2, destination="South", **s)
    post(inv, "Issue", 3, status=409, **s)
    s.update(site="South")
    issued = post(inv, "Issue", 3, **s)
    post(inv, "Return", 4, original=issued, **s)
    post(inv, "Return", 5, original=issued, status=409, **s)
    assert view(inv)["value"] == 155 and view(inv)["units"] == 1
    call(other, "operations/" + str(inv), status=403)
    post(inv, "Issue", 5, c=auditor, status=403, **s)
    call(
        boss,
        "records/" + str(inv),
        dict(
            kind="Inventory", title="Bad edit", owner=owner, stage="Issued", version=5
        ),
        409,
        method="PUT",
    )

    def race(c):
        return c.post(
            "/api/v1/operations/" + str(inv),
            json=dict(
                request=str(uuid.uuid4()),
                action="Issue",
                ref="dispatch",
                version=5,
                **s
            ),
        ).status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(race, [boss, login("Organization Owner")])) == [200, 409]
    assert view(inv)["units"] == 0
    print(
        "PASS serial receipts, transfer, valuation, return, stale edit, concurrent issues, tenant and auditor denial",
        flush=True,
    )
    invoice = create("Invoices", "Draft")
    post(invoice, "Invoice", 1)
    receipt = post(invoice, "Collect", 2, amount=900)
    post(invoice, "Collect", 3, amount=301, status=409)
    post(invoice, "Match", 3, amount=899, original=receipt, status=409)
    post(invoice, "Match", 3, amount=900, original=receipt)
    post(invoice, "Collect", 4, amount=300)
    state = view(invoice)
    assert state["stage"] == "Paid" and state["outstanding"] == 0
    assert sum(e["amount"] for e in state["events"] if e["debit"] == "Bank") == 1200
    assert all(e["credit"] and e["debit"] for e in state["events"] if e["amount"])
    print(
        "PASS invoice posting, split receipts, overpayment rejection and reconciliation",
        flush=True,
    )
    emp = call(employee, "workspace")["user"]["id"]
    previous = date.today().replace(day=1) - timedelta(days=1)
    pay = create("Payroll", "Draft")
    args = dict(
        employee=emp,
        month=previous.strftime("%Y-%m"),
        regular=160,
        amount=100,
        overtime=150,
        allowance=1000,
        deduction=200,
    )
    post(pay, "Payroll", 1, **args)
    post(create("Payroll", "Draft"), "Payroll", 1, status=409, **args)
    slips = call(employee, "mobile/payslips")
    assert (
        len(slips) == 1 and slips[0]["net"] == 16800 + (previous.day * 8.5 - 160) * 150
    )
    assert not call(boss, "mobile/payslips")
    print(
        "PASS payroll hours, allowances, overtime, deduction, duplicate prevention and private payslip",
        flush=True,
    )
    ticket = call(customer, "portal/request", dict(title="Service test"))["id"]
    post(ticket, "Resolve", 1, status=409)
    service = login("Service Manager")
    assert ticket in {r["id"] for r in call(service, "workspace")["records"]}
    assert ticket in {r["id"] for r in call(customer, "workspace")["records"]}
    post(ticket, "Start", 1, c=service)
    post(ticket, "Resolve", 2)
    post(ticket, "Rate", 3, c=customer, units=5)
    post(ticket, "Close", 4)
    post(ticket, "Reopen", 5, c=customer)
    assert view(ticket)["stage"] == "Open"
    for kind in ["AMC contracts", "FMS contracts"]:
        rid = create(kind, "Active")
        post(rid, "Renew", 1, ends=str(date.today() + timedelta(days=365)))
        assert view(rid)["stage"] == "Renewed"
    project = create("Projects", "In progress")
    task = dict(kind="Tasks", title="Install", owner=owner, stage="Open")
    child = call(boss, "records", dict(task, source=project))["id"]
    post(project, "Handover", 1, status=409)
    call(
        boss, "records/" + str(child), dict(task, stage="Done", version=1), method="PUT"
    )
    post(project, "Handover", 1)
    print(
        "PASS service resolution, rating and reopen, AMC/FMS renewal, project task gate and handover",
        flush=True,
    )
    backup = call(platform, "organizations/" + tenants["cedar"] + "/backup", {})
    call(platform, "platform/backups/" + backup["id"] + "/verify", {})
    print("PASS recovery verification with ledger entries", flush=True)
