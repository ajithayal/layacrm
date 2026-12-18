# Laya CRM implementation review • 14 December 2026

**Decision — local evaluation only.** The SRS V1.0 remains the acceptance baseline. No department or enterprise module has passed full acceptance. The local workspace remains uninitialized. First-time setup grants MD access, so keep it private.

## Changes since the original dashboard

The baseline stored employees, sessions, records, audit events and a one-time setup marker. Branches and teams were free text. There was no persisted approval or case history. The initial audit found zero employees and records. No customer, employee, policy or demonstration transaction was added to the live database. Startup created additional tables. No existing table or column was dropped.

| View | Working behavior | Remaining acceptance work |
|---|---|---|
| Organization | Add branch/department/team combinations, filter directory, assign manager and employment metadata, prevent reporting cycles, suspend accounts, invalidate sessions and limit transfers | Independent branch masters and lifecycle, multiple grants, full employment records, identity review and HR documents |
| Administration | MD grants technical directory access independently of the six roles. Technical admins can read the directory and create units. Business review authority comes from a separate role and policy. | More granular administration, independent policy publication and restricted audit roles |
| Policies | MD builds ordered levels using named reviewers. Each level requires all selected reviewers. Match by department, branch, type, inclusive whole-rupee limits and priority. Retire policies for future submissions. | Draft simulation and independent publication, quorum, currency, budget accumulation, delegation, escalation and notifications |
| Approvals | Snapshot, pending edit lock, decision with reason and identity, history, withdrawal, return and revision. Reject self-review and repeat reviewers. No matching policy holds submission. | Signed evidence, formal revocation, restricted financial authority, immutable audit storage and concurrent stress tests |
| Commercial cases | Customer enquiry generates a linked lead and LC reference. A department assignee records each handoff. Separate quote and purchase reviews are mandatory. Internal handoffs cover technical work, BOM, RFQ, comparison, quote, customer PO, requisition, purchase, receipt, quality, dispatch, installation, verification, sign-off, invoice, collection, warranty and closure. | This records internal evidence. It does not transmit RFQs, issue legal documents, post to a ledger or move funds. Quantities are aggregated across the BOM. SKU-level allocations, returns, serialized stock, invoice uniqueness across cases, tax, credit checks, corrections, milestone invoices, vendor matching and reconciliation remain open. |

## How to evaluate

1. Open http://127.0.0.1:8010 locally. Complete setup privately with a unique password of at least 12 characters. The first MD defaults to Sales / General.
2. Use Employees to create accounts. Use Organization for reporting lines, transfers and technical access. Use the same branch for the Sales, Support, Purchase, Store, Operations and Accounts assignees. A branch or team change requires reassignment of existing owned records first.
3. In Policies publish separate Commercial quotation and Commercial purchase routes. Assign independent reviewers who do not contribute to the case. A commercial purchase rule matches the selected landed cost. A quotation rule matches the gross quote. No organization-specific approval limits are preloaded.
4. Sales creates an active customer, opens Commercial cases and assigns a lead to Support. At each stage the assignee supplies required evidence and routes the next step. Reviewers use Approvals. Refresh the inbox after someone else acts. Ordinary register stage labels do not release commercial transactions.
5. For a restart use the project README. Local PostgreSQL uses the compose volume and private .env. Back up and test restoration before using valuable data. The current startup path creates missing tables with SQLAlchemy. Upgrade scripts, coordinated migrations and rollback rehearsal remain release gates.

## Evidence and boundaries

- See [automated results](test-results.txt), [traceability matrix](traceability.csv) and the test sources in backend. The matrix includes 430 SRS excerpts and continuation items. Stable IDs are preserved for the 40 department entries, six asset requirements, eight NFRs and ten UAT scenarios. Other IDs identify source positions. Some rows contain grouped requirements or supporting context. A dash indicates no mapped implementation. The rows are not a completion percentage.
- SQLite verified private setup, login, logout, record scope and stale writes. Fresh PostgreSQL databases verified a legacy employee survived additive creation, six-role scope with 259 employees, eight department mappings, suspension, reporting cycles, policy limits, return and resubmission, duplicate decisions and cross-department approvals.
- The commercial API test uses isolated roles and 22 history events. It checks direct-edit denial, invalid assignments, both approval gates, mismatched PO totals, partial dispatch and receipts, excess amounts, stale retries, Support pricing redaction and executive visibility. This is one controlled path, not full business UAT.
- Playwright in the local browser verified policy publication, record creation, submission, review by Accounts and a persisted reason. In a 390 px viewport the expanded organization editor measured 375 px content against 375 px client width. Reporting assignment persisted. Browser tests use disposable SQLite on port 8011, never the live workspace.
- TypeScript and Vite production compilation and Docker build passed. The non-root container requires DATABASE_URL. The test client reports an httpx deprecation warning. No external services were contacted by the business workflows.

## Reproduce

Run from the project root in PowerShell with Docker Desktop and the local database service running.

```powershell
npm.cmd run build
$env:TEST_PG='1'
.\.venv\Scripts\python.exe -m unittest -v backend.test_crm backend.test_enterprise backend.test_commercial
docker build -t layacrm:commercial .
```

The tests use generated test database names, with cleanup scoped to those databases. Use a fresh process for the suite. Run the browser fixture separately with `.\.venv\Scripts\python.exe -m backend.browser_fixture` for local QA only. Stop it after use.

## Release gates and proposed staging architecture

Before public use, protect initial registration, implement MFA and Entra SSO, harden sessions and rate limits, restrict sensitive fields, move secrets to managed storage, enforce TLS, audit exports, test backups, and obtain independent security review. Add pagination and load-test 250 concurrent sessions. The account-count check does not demonstrate throughput. Staff onboarding still accepts free-text branch and team names. Full record lifecycle, imports, exports, attachments, advanced filtering and department reporting remain incomplete.

Future phases cover departmental depth including payroll, tender and SLA management, asset registration and custody, portal isolation, governed AI integrations, native mobile clients, push notifications and reporting exports. No production credentials, AWS resources, email accounts or AI providers were configured.

For an initial staging experiment, budget two private ECS tasks across zones with 1 vCPU and 2 GiB each, an ALB with HTTPS and WAF, and encrypted RDS PostgreSQL with 2 vCPU, 8 GiB and 100 GiB storage. Treat these as planning assumptions. Measure CPU, connections, latency and storage before sizing production. Keep region, subnets, task count, scaling thresholds, DB class, retention and secrets configurable. Supply DATABASE_URL via Secrets Manager and SECURE_COOKIE=1 behind TLS. Add private S3 for scanned attachments, SQS with dead-letter queues and an outbox worker, Redis for shared ephemeral state, CloudWatch alarms and CloudTrail. These services and infrastructure code remain pending. Isolate staging and production. Test encrypted point-in-time recovery and cross-region restoration against the SRS proposals of 15-minute RPO and four-hour RTO before accepting them.


## Commercial browser regression

The saved enquiry showed a blank page when the API omitted the suspended-owner replacement list. The API now returns a list and the client tolerates older responses. The regression test checks the list. After reload the browser displayed LC-1 and its linked lead, saved a Sales-to-Support handoff, and showed the new due date, technical requirement step and both history entries. The rest of the case path was tested through the API.
