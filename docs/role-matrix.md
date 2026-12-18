# Role verification and demo directory

Each identity uses the temporary password in the demo session file. Choose cedar or ocean. The platform administrator signs in through Platform administrator login. Internal profiles combine the existing hierarchy with access profiles. The owner uses MD access and the managing director uses CEO access. A menu entry describes navigation, not unconditional authority to perform every action.

| Role | Demo account | API checks passed | Visible pages in Chrome |
|---|---|---|---|
Platform Super Admin | platform@example.org | bootstrap, login, directory, logout, denied after logout | Platform console
Organization Admin | admin@example.org | login, workspace, tenant filtering, platform denial, monthly hours and 50 payroll rows, app roster, business denial, logout, denied after logout | Company settings, Employee App Management, Organization, Employees
Organization Owner | organization-owner@example.org | login, workspace, tenant filtering, platform denial, related record creation, cross-tenant source denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Commercial cases, Approvals, Archive, Customers, Leads, Opportunities, Quotations, Sales orders, Tenders, Vendors, Products, Services, Purchase requests, Purchase orders, Goods receipts, Stock requests, Inventory, Tasks, Projects, Tickets, IT assets, AMC contracts, FMS contracts, Service visits, Invoices, Receivables, Expenses, Leave requests, Recruitment, Payroll, Offboarding, Role management, Organization, Policies, Employees, Audit log
CEO or Managing Director | ceo-or-managing-director@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Commercial cases, Approvals, Customers, Leads, Opportunities, Quotations, Sales orders, Tenders, Vendors, Products, Services, Purchase requests, Purchase orders, Goods receipts, Stock requests, Inventory, Tasks, Projects, Tickets, IT assets, AMC contracts, FMS contracts, Service visits, Invoices, Receivables, Expenses, Leave requests, Recruitment, Payroll, Offboarding
Sales Manager | sales-manager@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Customers, Leads, Tasks, Tenders, Leave requests, Opportunities, Quotations, Sales orders
Sales Executive | sales-executive@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Customers, Leads, Tasks, Leave requests, Opportunities, Quotations, Sales orders
Pre-Sales Engineer | pre-sales-engineer@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Customers, Leads, Tasks, Leave requests, Opportunities, Quotations, Products, Services
Purchase Manager | purchase-manager@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Purchase requests, Leave requests, Vendors, Purchase orders, Goods receipts
Purchase Executive | purchase-executive@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Purchase requests, Leave requests, Vendors, Purchase orders
Inventory Manager | inventory-manager@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Stock requests, Leave requests, Products, Goods receipts, Inventory, IT assets
Store Executive | store-executive@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Stock requests, Leave requests, Goods receipts, Inventory
Project Manager | project-manager@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Customers, Tasks, Projects, Leave requests, Sales orders, Expenses, Service visits
Project Engineer | project-engineer@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Projects, Leave requests, Expenses, Service visits
Service Manager | service-manager@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Tickets, Leave requests, IT assets, AMC contracts, FMS contracts, Service visits
Help Desk Executive | help-desk-executive@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Customers, Tasks, Tickets, Leave requests, Service visits
Field Support Engineer | field-support-engineer@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Tickets, Leave requests, Expenses, IT assets, Service visits
Remote Support Engineer | remote-support-engineer@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Tickets, Leave requests, IT assets
Resident Engineer | resident-engineer@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Tickets, Leave requests, FMS contracts, Service visits
Finance Manager | finance-manager@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Receivables, Leave requests, Sales orders, Purchase orders, Invoices, Expenses
Accountant | accountant@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Receivables, Leave requests, Invoices, Expenses
HR Manager | hr-manager@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Leave requests, Expenses, Recruitment, Offboarding
HR Executive | hr-executive@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Leave requests, Recruitment, Offboarding
Payroll Administrator | payroll-administrator@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Leave requests, Expenses, Payroll
Reporting Manager | reporting-manager@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Projects, Leave requests, Expenses
Employee | employee@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, task creation, logout, denied after logout | Dashboard, Employee app, Coordination, Approvals, Tasks, Leave requests, Expenses
Customer | customer@example.org | login, workspace, tenant filtering, platform denial, own records, submission, restricted fields, directory, app and export denied, logout, denied after logout | Customer portal
Vendor | vendor@example.org | login, workspace, tenant filtering, platform denial, own records, submission, restricted fields, directory, app and export denied, logout, denied after logout | Vendor portal
Auditor | auditor@example.org | login, workspace, tenant filtering, platform denial, module list, employee app, app management denial, create denied, logout, denied after logout | Dashboard, Employee app, Coordination, Customers, Leads, Opportunities, Quotations, Sales orders, Tenders, Vendors, Products, Services, Purchase requests, Purchase orders, Goods receipts, Stock requests, Inventory, Tasks, Projects, Tickets, IT assets, AMC contracts, FMS contracts, Service visits, Invoices, Receivables, Expenses, Leave requests, Recruitment, Payroll, Offboarding

All 28 sign-ins rendered at 1440 and 390 pixels. The owner sweep opened each of its sidebar pages. Customer and vendor checks submitted a request. Other identities were checked at dashboard level. Password recovery, edits, approvals, deletion, exports and direct links were sampled separately and are not proven for every identity.

## Seed totals per tenant

| Register | Rows |
|---|---:|
Customers | 50
Vendors | 30
Products | 200
Services | 40
Leads | 100
Opportunities | 50
Quotations | 60
Sales orders | 30
Purchase requests | 50
Purchase orders | 30
Goods receipts | 30
Inventory | 100
Stock requests | 40
Projects | 20
Invoices | 50
Receivables | 40
IT assets | 150
AMC contracts | 25
FMS contracts | 10
Tickets | 200
Service visits | 55
Tasks | 100
Tenders | 10
Expenses | 100
Leave requests | 50
Payroll | 150
Recruitment | 15
Offboarding | 5

Total of 1,790 register entries, plus 9,000 attendance punches, 50 reviews and 450 mobile reports. The seed creates 50 internal staff, two external identities and a separate administrator for each organization.
