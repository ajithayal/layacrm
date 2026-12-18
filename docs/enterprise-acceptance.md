# LAYA CRM enterprise acceptance review

16 December 2026 · Local Windows environment · React, FastAPI and PostgreSQL

**Release decision — hold production rollout.** A runnable local application and separate fictional demonstration are available. The role and workflow checks below cover defined scenarios. Several business processes still require specialized logic, integrations and operational sign-off.

## Sign-in and verification

Use [local CRM](http://127.0.0.1:8010/) for the persistent database and [Cedar](http://localhost:18768/org/cedar/login) or [Ocean](http://localhost:18768/org/ocean/login) for the disposable demo. Keep the different hostnames so the cookies stay separate. The local platform has already been initialized. It had zero tenants at migration. Real credentials were left unchanged.

* Use the existing platform administrator to create organizations. On a fresh database use First-time setup once with the deployment bootstrap key.
* For a demo use organization-owner@example.org for the executive workspace, admin@example.org for organization settings and employee app management, or employee@example.org for self-service. Use the Platform administrator login link for platform@example.org.
* Each demo session creates a random temporary password and prints the path to its local access file. Do not reuse the password or enter real data. All demo mail transport is disabled. The disposable database is removed on normal shutdown after two hours. To stop early, create an empty file called stop in the same temporary directory as demo-access.txt. Rerun the demo command in the [operations guide](enterprise-operations.md) to create a clean session.
* [Role permissions and demo directory](role-matrix.md) · [API check details](role-checks.json) · [Browser results](role-pages.json) · [HTTP timings and responsive evidence](measurements.md) · [OpenAPI contract](api-v1.json)

## Audit and acceptance coverage

The original application included ten business registers, a six-level staff hierarchy, permission profiles, approval routing, a commercial case workflow and invitation-based registration. The changes add centralized provisioning, licenses, email processing, recovery, eighteen further registers, related-record links, external portals, employee release, attendance and request review. The interface uses original styling. No licensed PreAdmin template was available.

The percentages below measure **verified checkpoints**, with equal weight for each item separated by a slash. They are a test coverage indicator. They do not estimate development effort or certify full feature completion. A page opening counts only as a navigation check. Pending items include missing functionality and tests without sufficient evidence.

| Area | Verified | Passed checkpoints | Outstanding checkpoints |
|---|---:|---|---|
| Platform administration | 5/7 · 71% | Bootstrap and login / two tenants / duplicate request handling / suspend and reactivate / overview UI | Every create and edit form permutation / multi-administrator recovery |
| Licensing | 5/7 · 71% | Activation and replay prevention / user and branch limits / module denial / expiry and renewal / revocation | Automated recurring billing / all plan changes under load |
| Organization | 3/5 · 60% | Separate login / settings and directory / branch and department persistence | Full onboarding import / all policy changes through UI |
| CRM | 4/6 · 67% | Lead case through closure / approval gates / linked opportunities / customer navigation | Campaign automation / all sales conversions and revisions |
| Purchasing | 3/5 · 60% | RFQ and offer selection / PO and requisition stages / vendor submission | Vendor reconciliation / complete returns processing |
| Inventory | 6/6 · 100% | Inward / quality check / dispatch / atomic stock ledger / serial tracking / weighted valuation | Further testing of high-volume stock movements |
| Finance | 5/6 · 83% | Case invoice / collection / permitted workbook export / balanced posting / bank matching | Statutory taxes |
| HRMS | 3/6 · 50% | Employee directory lifecycle / leave access restrictions / recruitment and offboarding pages | Hiring-to-exit automation / HR document controls / final settlements |
| Payroll | 4/5 · 80% | Three months of example entries / attendance workbook / wage calculation / payslip privacy | Automatic statutory deductions |
| Employee app | 5/7 · 71% | Browser dashboard / bulk release / individual activation / revocation / signed Android debug build | Native iOS build / offline sync and push |
| Attendance | 5/8 · 63% | Punch order and duplicates / breaks / simulated GPS / location approval / monthly working time | Device accuracy / shift roster and overtime rules / fraud controls |
| Service desk | 4/5 · 80% | Ticket submission / scoped status / resolution and reopen / customer rating | Automated escalation notifications |
| Projects | 3/5 · 60% | Project page / implementation and technical verification / sign-off and closure stages | Resource scheduling / full handover documents |
| AMC and FMS | 3/5 · 60% | Warranty and AMC case stage / contract and visit pages / renewal transaction | Field visit evidence / FMS staffing |
| IT assets | 5/7 · 71% | Asset register navigation / assigned customer visibility / quantity reconciliation and itemization / device edit and duplicate checks / Excel summary and CSV export | Complete custody and disposal / warranty automation |
| Customer and vendor | 3/5 · 60% | Separate restricted views / ticket and quotation submission / denial of directory and exports | Full product, warranty and RMA self-service / complete finance exchange |
| Central email | 5/6 · 83% | Credential encryption / simulated acceptance / timeout and retry / reminder deduplication / one verified Gmail inbox delivery via connector | Live CRM SMTP authentication and delivery |
| Roles and isolation | 4/6 · 67% | 28 API sessions / 28 browser sign-ins / cross-tenant checks / platform API denial | Full action and reset matrix for each identity / independent security review |
| Demo | 3/5 · 60% | Two organizations / seeded counts and links / isolated automatic teardown | Complete case and document samples / every module-specific scenario |
| Interface and charts | 3/5 · 60% | Responsive page sweeps / owner sidebar sweep / populated role dashboards | Independent numeric reconciliation of every chart / every interaction and accessibility path |
| Build and operations | 4/6 · 67% | Frontend build / Docker deployment / tenant restore / fresh database restore | External production deployment / sustained load and disaster recovery exercise |

## Test results and boundaries

The isolated API suite provisioned organizations with a shared administrator email and separate licenses. The tests rejected invalid, expired, replaced and consumed keys, blocked access after suspension and revocation, checked disabled modules and verified the other tenant remained accessible. A cross-tenant source ID was rejected. Technical administrators could manage releases without access to business exports. Portal responses omit staff, notes and internal pricing. A public registration test checked the default 14-day, ten-seat trial and one-time password recovery.

Nine existing regression tests passed, including the 19-stage commercial case with 22 history events, stale revisions, review access and permission delegation. The existing PostgreSQL tenancy regression passed. The commercial case workflow and the new registers are separate. A stage entry or linked record does not automatically post a transaction in another register.

The browser sweeps covered 903 business and 238 tenant page-width checks, with no recorded layout findings. Three HTTP 401 responses were expected initial signed-out workspace checks. A further role run used 1440 and 390 pixel widths, opened the 39 owner menu destinations, and submitted customer and vendor forms. The 903 business checks predate the final Excel links and portal spacing changes. The 238 tenant checks include name-first invitation entry, returning with a code, the eight-step wizard and sign-in. The role sweep was repeated on the updated build. The later HTTPS employee test verified five-person release, activation, the simulated GPS punch cycle and widths from 360 to 1440 pixels. The application and demo sign-in screens were opened separately in Edge.

The monthly workbook check compared the seeded prior month with 8.5 hours per completed shift. The fixture checked all 50 rows for hours and zero unresolved shifts. Unresolved shifts are counted separately. The month uses the punch-in date in India. The employee dial uses an eight-hour visual reference. The release shift is a name, without roster enforcement. Mobile expense, daily report and leave submissions have their own review queue.

Encrypted tenant restore was tested after suspension with a matching organization code. The wrong code was rejected. An encrypted platform archive passed the restore utility's archive listing. The container drill started the API and frontend on PostgreSQL 16 and restored a separate dump into a fresh database in the same disposable cluster. It checked a marker, seven plan entries and the number of row-security policies. Cross-host recovery, credential rotation and production failover were not exercised.

The operations suite exercised serial receipts, transfers, weighted valuation, returns, concurrent issue attempts, invoice collections and bank matching. Payroll tests covered base hours, overtime, allowances, deductions, duplicate prevention and private payslip access. The service scenario covered resolution, rating and reopening. Project handover required completed tasks. AMC and FMS renewal created related contracts. The Chrome suite exercised these screens in a disposable organization.

### Browser evidence

[Super Admin](visual/demo-platform-super-admin-1440.jpg) · [Owner](visual/demo-organization-owner-1440.jpg) · [Release management](visual/employee-release-1440.jpg) · [Employee phone view](visual/employee-home-390.jpg) · [Customer](visual/demo-customer-390.jpg) · [Vendor](visual/demo-vendor-390.jpg) · [Email configuration](visual/after-email-manager.jpg)

## Remaining production gates

1. Configure a trusted HTTPS deployment, stable public URL, protected encryption key, separate database privileges and off-host encrypted backup retention. The development stack uses a privileged PostgreSQL connection for migrations and the control plane.
2. Validate live SMTP with a controlled mailbox and explicit authorization. The local app uses HTTP, so password entry is disabled there. A single live registration invitation was delivered from the central Gmail account to itself through the connected Gmail service. CRM SMTP has no saved App Password.
3. Complete the outstanding transaction, payroll, service and portal functionality above. The named demo profiles are fixtures. New tenants require role setup in Role management and do not automatically inherit the demo configuration.
4. Complete physical-device, authorization, concurrency, load and accessibility verification. The browser app includes a manifest and asset cache. The Android debug build passed signature verification. Device testing needs a reachable trusted HTTPS server. iOS source awaits a Mac build. Offline sync and store submissions are pending.
5. Use the licensed organization creation workflow. The existing manual platform invitation route remains compatible with legacy lifetime access. Limit that route to administrators authorized to issue such access. Public registration is trial-limited.
