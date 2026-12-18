"""Business registers using the existing versioning, approvals and access policies."""

PORTALS = {
    "Customer": [
        "Sales orders",
        "IT assets",
        "AMC contracts",
        "FMS contracts",
        "Tickets",
        "Service visits",
        "Invoices",
    ],
    "Vendor": ["Purchase requests", "Purchase orders", "Goods receipts", "Quotations"],
}
GROUPS = {
    "CRM": [
        "Customers",
        "Leads",
        "Opportunities",
        "Quotations",
        "Sales orders",
        "Tenders",
    ],
    "Purchasing & stock": [
        "Vendors",
        "Products",
        "Services",
        "Purchase requests",
        "Purchase orders",
        "Goods receipts",
        "Stock requests",
        "Inventory",
    ],
    "Delivery & support": [
        "Tasks",
        "Projects",
        "Tickets",
        "IT assets",
        "AMC contracts",
        "FMS contracts",
        "Service visits",
    ],
    "Finance": ["Invoices", "Receivables", "Expenses"],
    "People": ["Leave requests", "Recruitment", "Payroll", "Offboarding"],
}
STAGES = {
    "Opportunities": ["Discovery", "Proposal", "Negotiation", "Won", "Lost"],
    "Quotations": ["Draft", "Sent", "Accepted", "Declined", "Expired"],
    "Sales orders": ["Draft", "Confirmed", "Dispatched", "Completed", "Cancelled"],
    "Vendors": ["Active", "Suspended", "Inactive"],
    "Products": ["Active", "Discontinued"],
    "Services": ["Active", "Inactive"],
    "Purchase orders": ["Draft", "Ordered", "Part received", "Received", "Cancelled"],
    "Goods receipts": ["Pending", "Inspected", "Accepted", "Returned"],
    "Inventory": ["Available", "Reserved", "Issued", "Returned"],
    "Invoices": ["Draft", "Issued", "Overdue", "Paid", "Cancelled"],
    "Expenses": ["Draft", "Submitted", "Reimbursed", "Rejected"],
    "IT assets": ["In stock", "Assigned", "Under repair", "Retired", "Stock fault", "Balance"],
    "AMC contracts": ["Draft", "Active", "Renewal due", "Expired", "Renewed"],
    "FMS contracts": ["Draft", "Active", "Renewal due", "Expired", "Renewed"],
    "Service visits": ["Scheduled", "On site", "Completed", "Cancelled"],
    "Recruitment": ["Applied", "Interview", "Offer", "Hired", "Declined"],
    "Payroll": ["Draft", "Reviewed", "Processed", "Paid"],
    "Offboarding": ["Requested", "Handover", "Cleared", "Closed"],
}
SOURCES = {
    "Leads": ["Customers"],
    "Opportunities": ["Customers", "Leads"],
    "Quotations": ["Opportunities", "Leads", "Customers"],
    "Sales orders": ["Quotations", "Customers"],
    "Projects": ["Sales orders", "Customers"],
    "Tasks": ["Projects", "Tickets"],
    "Purchase requests": ["Products", "Projects"],
    "Purchase orders": ["Vendors", "Purchase requests", "Sales orders"],
    "Goods receipts": ["Purchase orders"],
    "Inventory": ["Products", "Goods receipts"],
    "IT assets": ["Inventory", "Customers"],
    "Invoices": ["Sales orders", "Projects", "AMC contracts", "FMS contracts"],
    "Receivables": ["Invoices"],
    "AMC contracts": ["Customers", "IT assets", "AMC contracts"],
    "FMS contracts": ["Customers", "Projects", "FMS contracts"],
    "Tickets": ["Customers", "IT assets", "AMC contracts", "FMS contracts"],
    "Service visits": ["Tickets", "AMC contracts", "FMS contracts"],
    "Expenses": ["Projects", "Service visits"],
    "Stock requests": ["Inventory", "Projects"],
}


def migrate(engine):
    with engine.begin() as c:
        run = c.exec_driver_sql
        run("select pg_advisory_xact_lock(739125020)")
        if run("select 1 from laya_control.migrations where version=4").scalar():
            return
        run(
            """create table laya_shared.record_sources(
            tenant_id uuid not null default nullif(current_setting('laya.tenant',true),'')::uuid,
            child int not null, source int not null, primary key(tenant_id,child), check(child<>source),
            foreign key(tenant_id,child) references laya_shared.records(tenant_id,id),
            foreign key(tenant_id,source) references laya_shared.records(tenant_id,id))"""
        )
        run("alter table laya_shared.record_sources enable row level security")
        run("alter table laya_shared.record_sources force row level security")
        expr = "tenant_id=nullif(current_setting('laya.tenant',true),'')::uuid"
        run(
            f"create policy tenant_boundary on laya_shared.record_sources using ({expr}) with check ({expr})"
        )
        run(
            "grant select,insert,delete on laya_shared.record_sources to laya_workspace_v1"
        )
        run("insert into laya_control.migrations(version) values(4)")
