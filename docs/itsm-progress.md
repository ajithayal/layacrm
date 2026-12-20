# Laya CRM · IT asset and service desk verification

Local development on main based on 8f3f7d1. Partial implementation. No production release or live role migration.

## Scope and gaps

| Area | Status | Evidence or limitation |
| --- | --- | --- |
| Baseline and recovery | Verified locally | Encrypted dump and environment backup under ignored .local/backups/pre-itsm-*.fernet. Verified configuration bytes. Restored the dump to an independent PostgreSQL 19 cluster with no owner restoration. Compared 29 employees and 31 records with local source. This does not prove a complete production failover. |
| Horizontal navigation | Partial | Shared ModuleNav in internal, platform, customer, vendor and inventory views. Arrow, Home, End, active item and scrolling support. Older component-specific inner menus remain. |
| Inventory, dashboard and import | Existing / partial | Existing inventory totals, groups, balances, devices, license counts, register views, import and print workflows retained. Full consolidated IT dashboard, import regression, physical audit and procurement integration pending. |
| My Assets | Partial | Personal assignment uses saved employee ID first. Legacy fallback requires register ownership and matching or empty custodian. Category, serial, configuration, issue date, warranty and device-linked requests. Personal photo and document permissions still need work. |
| Approvals | Partial | Direct requests require an employee app administrator review. Optional manager route uses existing reporting assignment or scoped same-branch candidates. Selected reviewer validated at submission and decision. Existing general review endpoint refuses assigned reviews. Decision reason recorded for manager decisions. No complete multi-level policy, escalation, delegation, HR onboarding or management proxy workflow. |
| Handover | Partial | Approved single-device requests only. Uses the existing records, mobile reports, history and permission checks. Requires stock, matching version and independent review. An enabled IT assets policy blocks this issuance path until policy integration is complete. Stock reservation, multi-item handover, transfer inspection, damaged returns and offboarding clearance remain pending. |
| Ticket dashboard | Verified on demo | Employee support history, register tickets, assigned technician queue, app administrator queue, customer ticket listing and feedback controls. Totals show current status. Charts group creation times into 14 rolling 24-hour periods. Legacy records with no priority are marked Unspecified. Rejected tickets remain in the list outside the four active metrics. |
| Service workflow | Partial | Employee submissions, approval, assignment to eligible same-branch support staff, conversation, private notes, state transitions and employee receipt. Existing customer/registered ticket operations stay separate. Business-hour SLA, attachments, notification delivery, incident linkage, automatic routing, escalation and integrated reporting still pending. |
| Vendor repair, rentals and standby | Missing integrated flows | Existing stock groups alone do not implement RMA, replacement linkage or reconciliation. |
| QR and barcode | Existing | Existing designer preserved. No new printer, scan hardware or 50-label tests. |
| Software, warranties, maintenance, audit and disposal | Partial | Existing fields and license quantities retained. Renewal scheduling, seat enforcement, physical audit and disposal approvals outstanding. |
| Network inventory, topology, floor plans, rack, IPAM | Missing new workflows | No new design or address management tools in this increment. |
| Discovery, monitoring, CMDB and configuration | Unverified / pending | No infrastructure connections, scans, credentials, production actions or external delivery. |
| Role migration | Pending | Existing permissions retained. No 18-role conversion, account promotion, department move, or assignment of a live team. No inferred privileges from job titles. |

## API and permission boundaries

- Employee app access requires an active personal grant for assigned devices, service requests, messages and confirmations. The personal history and summary responses omit private messages.
- GET mobile/assets/approvers resolves permitted reviewers. GET assets/requests/pending and POST assets/requests/{reference}/decision restrict a decision to the selected eligible approver.
- GET assets/handover/queue and POST assets/handover/{reference} require MD or Asset Manager plus effective asset view, edit and assignment permissions. POST mobile/receipt/{reference} checks employee, device assignment and revision.
- GET and POST mobile/manage/support use the existing employee app administrator or eligible Support staff with an active app grant, ticket view, edit and notes rights. Staff access is restricted to their assigned, approved IT tickets in their branch. POST mobile/support handles the requester's conversation.
- No new schema migration. The changes extend existing JSON details, asset history and report statuses. Rollback requires preserving these rows and reviewing pending and issued requests before using an older binary. Do not overwrite a populated database with the test restore.
- Platform and vendor accounts get no new employee access. Customer ticket access remains subject to portal sharing. Audit and role scopes use existing permissions.

## Reproduction on Windows

Use the existing local dependencies and PostgreSQL 19. From the project root, run in a private PowerShell session.

```powershell
npm.cmd run build -- --outDir .local/itsm-dist
$env:QA_BUILD_DIR='.local/itsm-dist'
$env:QA_UI_PORT='18803'
$env:QA_ITSM='1'
$env:DASHBOARD_SHOW='1'
$env:LAYA_DEMO_PASSWORD=[guid]::NewGuid().ToString('N')+'!Za3'
$env:TEST_PASS=$env:LAYA_DEMO_PASSWORD
$env:LAYA_ORIGIN='http://127.0.0.1:18803'
$job=Start-Job -WorkingDirectory (Get-Location).Path -ScriptBlock { .\.venv\Scripts\python.exe -u -m tools.isolated_pg laya-demo }
```

Wait for the dashboard availability message with `Receive-Job $job -Keep`. Use an unused port and a fresh fixture for the stock race. Run `node tools/itsm-browser.mjs` in the parent session. The test consumes the fixture's spare device. Never run against live data.

## Evidence

- TypeScript and Vite build passed. Large bundle warning remains.
- SQLite tests run in separate interpreters with `.\.venv\Scripts\python.exe -m unittest -v backend.test_crm`, then test_access, test_enterprise and test_commercial. Nine tests passed. `.\.venv\Scripts\python.exe -m tools.isolated_pg test` passed the PostgreSQL tenant test.
- Chrome via Playwright used fresh contexts for employee, admin, support, customer, vendor, md, ceo, hrmanager, hr, salesmanager, sales, presales, projectmanager, servicemanager, financemanager, accountant, procurement, inventory, warehouse, auditor and platform. Checked login, first visible module navigation and keyboard focus. These are 21 existing test accounts, not full coverage of all pages or the proposed 18 roles.
- Browser and authenticated request checks covered linked tickets, invalid custody, admin approval, technician assignment, denied writes, private note filtering, resolution, close, reopen, stale versions, manager rejection, administrator bypass denial, concurrent issuance with one success and one conflict, receipt and replay denial. The issue race uses browser session API requests. Physical handover was not performed.
- Employee support screenshots at widths 360, 390, 768, 1366 and 1920 are stored under .local/itsm-*.png. No horizontal document overflow. Browser log in .local/itsm6-check.log. Live workspace behavior, native devices, external notifications and printer output remain untested.

## Local files and synchronization

Changed backend/main.py, backend/mobile.py, src/Assets.tsx, src/EmployeeDesk.tsx, src/Mobile.tsx, src/Platform.tsx, src/employeeMenu.ts, src/main.tsx, src/menuRegistry.ts and tools/tenant_fixture.py.

Added backend/handover.py, src/Handover.tsx, src/ModuleNav.tsx, src/PersonalAssets.tsx, src/Tickets.tsx, src/module-nav.css, src/tickets.css, tools/itsm-browser.mjs and this report. No deletions. AGENTS.md remains in force unchanged. No staging, commit, push or deployment. Git synchronization for these edits requires owner approval.

## UI refinement pass

The shared navigation is applied by the existing workspace shells using the menu registry and employee menu. The sidebar retains main module groups. Module links scroll horizontally and support keyboard focus, arrow keys, Home and End. Company permissions, route resolution and backend models were left intact during visual refinement.

| Route or component | Refinement | Browser evidence |
| --- | --- | --- |
| Employee Assets overview and details | Custody cards, assigned status, device-specific actions, request events and acknowledgement | Employee, five widths. Linked ticket submitted on a disposable device. Repair, replacement and return forms use the existing service endpoint. Those three submissions were not individually exercised. |
| Employee Support, Tickets, Support queue | Status and assignment filters, sorting, separate private-note styling, contextual details and visible reply audience | Employee, administrator and technician at five widths. Submission through reopen tested in a separate fixture. |
| IT assets | Site and registration filters, unit distribution meters, active status filters and card/table choice | MD at five widths. Opened a device via Assigned and Card view. |
| Asset detail and edit | Section navigation, timeline filtering, attachment removal confirmation, unsaved reset and page-unload safeguards | Filtered Issued history. Dismissed reset after a QR change. Browser hash changes do not have a universal unsaved-edit guard. |
| Sticker editor | Keyboard movement, optional 1 mm snapping, preview zoom and fit | Decoded 50 by 25 mm preview at 1440, 768, 390 and 360 widths in Chrome. No device or printer validation. |
| Other registered workspace routes, platform and partners | Shared shell navigation only | First accessible menu and keyboard smoke test for 21 existing profiles. No exhaustive per-route functional or visual sign-off. |

The ignored .local/ui-review.html file compares 25 before and 25 after captures in the ui-before and ui-after folders. Run node tools/itsm-visual.mjs after with LAYA_ORIGIN and TEST_PASS pointing to an isolated, populated fixture. The fixture needs an assigned device and an approved ticket assigned to the demo technician. The before images precede this refinement and include the earlier service desk implementation. Additional evidence includes .local/ui-nav.log and .local/itsm7-check.log. TypeScript and Vite passed with the existing large bundle warning.

Additional tracked edits in this pass include src/AssetPage.tsx and src/StickerDesigner.tsx. Added tools/itsm-visual.mjs. No database or live infrastructure changes in this pass. No production readiness claim. Unimplemented topology, floor, rack, monitoring, IPAM, CMDB, rental/RMA and onboarding flows were not given simulated screens. Report builder, universal page-by-page refinement, complete policy configuration and all-role migration remain outstanding.
