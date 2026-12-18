# LAYA CRM frontend delivery and verification

15 December 2026 · Local development only · Partial delivery

[Codebase audit and missing server capabilities](console-review.md) · [Route matrix](route-matrix.csv) · [Open the visual comparison](visual/comparison.html) · [Browser measurements](visual/interaction-checks.json)

## Page-by-page Chrome review

[Search the report and open screenshots](visual/page-review.html) · [Business roles](visual/business-audit.json) · [Company and platform administration](visual/tenant-after-audit.json) · [Recovery checks](visual/recovery-checks.json)

Playwright opens Chrome with temporary accounts. The business run visits each role's sidebar entries and checks each page at seven viewport sizes. The MD run creates and updates all ten record types, checks the list, board and calendar views, archives and restores a task, opens a commercial case, and verifies saved edits after reload. The tenant run covers the entry pages, registration wizard, administrator menus, company tabs and saved settings. The report links the desktop captures. Negative tests run separately against a temporary SQLite database.

The fixes keep filters and the selected register view through empty searches, explain empty directory and activity results, scope compact sidebar styles to navigation, and dismiss open menus on Escape or outside clicks. The sign-in page handles unavailable discovery. Failed sign-out keeps a visible retry option. Expired sessions clear the previous workspace and pending reads are canceled on page exit. Commercial case forms now use the existing customer, lead and case grants. Server policy and live records are unchanged.

Run the following after building. The browser-only PostgreSQL run selects a temporary database port. The separate backend tenant test requires port 55432. The browser fixtures use loopback ports 18765 and 18766.

```powershell
.venv\Scripts\python.exe -m tools.console_fixture recovery
.venv\Scripts\python.exe -m tools.isolated_pg pages after
node tools/page-review.mjs
```

## What changed

The production build uses the existing React application. The installed versions were React 19.3.1, TypeScript 5.9.3 and Vite 6.4.6. No production dependencies were added. The normal entry remains / and the tenant sign-in query remains ?workspace=…. The application selects views with URL fragments so direct links and browser history work on the existing static server. The fragment cannot select an identity. An unknown or unavailable page falls back to the user's permitted home.

The workspace response supplies the authenticated user, enabled stages, record actions, company and directory rights. These drive the menu, search, form controls and data visible in each console. The business role selects the presentation. The server still decides authorization at every existing endpoint. The general search button and Ctrl+K search the loaded workspace. The input in the header filters the current view. Charts count authorized records, the time filter uses record creation dates, and the task calendar uses follow-up dates. A monetary pipeline is shown only when the value grant and row-level value permissions are present. Staff counts reflect the returned directory. Review counts use the authorized reviews endpoint.

| Console or view | Available behavior | Boundary |
| --- | --- | --- |
| MD | Pipeline by stage, active mix, selected KPIs, approvals, organization, policies, profile administration and audit | No income statement or strategic forecast feed |
| CEO and Management | KPI group, branch volumes, active records and stage summary | Delegated profile creation depends on effective grants |
| Manager | Department work queue, owner distribution, department KPIs and register analysis | Existing branch and department scope |
| Team Leader | Team task queue, workload and progress | Assignment and approvals remain subject to server permissions |
| Team Member | Personal schedule, task metrics and authorized records | No new HR or expense services |
| Coordination | Schedule across visible records, follow-ups, overdue counts and relevant KPIs | Available as a view to business users with visible registers. The API does not expose an independent Coordinator identity |
| Company administrator | Tenant configuration, branding, modules, branches, departments and directory | Technical administration stays separate from business authority |
| Platform administrator | Organization status, invitation flow, directory and audit | Separate platform session |

The profile editor uses the server catalog. View grants determine register navigation. The preview shows a single draft's register selections. Saved grants can be inspected through Assignments. Local KPI, chart, direction, sidebar and theme choices are scoped by workspace and user. They cannot publish settings to another user or grant privileges. The supplied tenant logo doubles as the favicon. The original branding endpoint exposes no separate favicon field.

## Reference and comparison

Playwright followed same-directory HTML links starting at the [reference dashboard](https://preadmin.dreamstechnologies.com/html/crm/index.html). The [page inventory](visual/reference.json) records 287 distinct successful HTML loads, including the error-page demonstrations. Requests initially limited by the server were retried at a lower rate. Pattern counts list cards, tables, forms, offcanvas panels, modals and ApexCharts containers in that order. These are DOM observations, not exhaustive interaction tests. Sixty reference screenshots and computed samples for 39 pages are stored locally for review. Production has no dependency on those files or the demo site.

The main dashboard uses a two-column analytics area above KPIs. The executive sample puts KPI groups first. Project views combine a recent-work table with distribution charts. The list and permission samples use compact headings, toolbars and tables. Sign-in uses a split image and form. The CRM retains its extra workspace field, invitation checks, native controls, existing imagery and labels. The eight-step wizard uses the same color, form, card and progress conventions.

| Measured item | Reference | LAYA at 1440 × 900 |
| --- | --- | --- |
| Sidebar and compact sidebar | 240 / 70 px | 240 / 70 px |
| Header | 57 px | 57 px |
| Search | 197 × 38 px | 197 × 38 px |
| Main navigation row | 207 × 36 px | 207 × 36 px |
| Body and title | Golos Text 14 / 20 px | Local Golos Text Variable 14 / 20 px |
| Main analytics card | Approximately 765 × 481 px at 260, 141 | 764.75 × 481 px at 260, 141 |
| KPI row top | 642 px | 642 px |

[Computed variables and layout samples](visual/tokens.json) include light, mini, dark and breakpoint observations. The reference uses #E41F07 primary, #FFA201 secondary, #1ABE17 success and #EF1E1E danger. Light surfaces use #F7F8F9, white, #E2E8F0 borders, #1F2020 headings and #707070 body text. Dark surfaces use #0C0C20 and #030318 with #161641 borders, #D9DCFF headings and #828997 secondary text. Cards have a 5 px radius and 20 px padding. The panel gap is 24 px and the standard shadow is 0 4px 4px rgba(219,219,219,.25). Desktop sidebar transitions use 250 ms and mobile uses 400 ms below 992 px. The app uses CSS charts and Lucide icons. Chart series, native date fields, artwork, some badges, controls and motion differ from the demo.

The [gallery](visual/comparison.html) has 62 updated views. All 178 linked image instances decoded in Chrome. Of those views, 54 have a baseline image. The remainder include new views or missing baseline captures. The matrix also identifies five blocked flows. A Tested status means the check in that row ran. It does not certify every operation on the page.

The comparison script downsamples each 1440 × 900 capture to 72 × 45 and averages absolute channel differences on a 0–255 scale. It excludes the upper-right date/action strip and disables screenshot animations. Fixture records use fixed titles and due dates. Variable timestamps, text, chart contents and artwork elsewhere still influence scores. Lower is closer on this limited color measure. Thirty of 54 paired views improved. The MD dashboard changed from 19.05 to 15.43 and role management from 7.35 to 5.89. The CEO comparison rose from 12.32 to 13.90. Some screens compare a dialog against a component catalog or a sparse fixture against a populated template. The figures cannot establish pixel parity.

## Regression and security results

- [Build](visual/build.txt) passed TypeScript checking and the Vite production build. Prettier passed on TSX, console.css and browser scripts. The project has no lint script. A separate Oxlint run found [one warning](visual/lint.txt) for the pre-existing unused Access component. The live entry uses Entry from Tenants.tsx.
- [Ten automated tests](visual/tests.txt) passed. Nine used isolated SQLite data. The tenant boundary test ran in a disposable PostgreSQL 19 cluster. Cases included authentication, department and team scope, delegated CEO and Manager role creation, denied broad grants, field omission, CSV redaction, session revocation, assignment, archive and restore, independent review levels, conflicts, commercial cases and cross-tenant record, export and document isolation. The test client emitted a deprecation warning.
- [Browser interaction log](visual/interaction-checks.json) covers layout switching, dark and RTL persistence, KPI selection, quick create, global search, CSV download, table controls, task creation and editing, custom role creation, clone form, assignment, hidden actions and direct-link fallback. [Before](visual/before-workflow.json) and [after](visual/after-workflow.json) browser tests created an employee, published a task policy, submitted a task and verified that only withdrawal was offered to its requester. A separate CEO approved the task and the event survived reload.
- PostgreSQL browser tests exercised first-time platform setup, platform login and manual invitation creation through the UI. Chrome verified that entering an email in the code field makes no registration request and that a pasted code with surrounding spaces opens the wizard. The tests completed all eight steps, provisioning, administrator sign-in and company settings. A new branch and department survived reload. SMTP was disabled throughout.
- [Workspace checks](visual/responsive.json) recorded zero document overflow and no uncaught page exceptions across 20 MD views × seven sizes. [Tenant checks](visual/after-tenant-checks.json) recorded zero overflow across 27 states × seven sizes. [Role captures](visual/after-checks.json) include the other five business roles at the same sizes. Tested sizes were 1920 × 1080, 1440 × 900, 1366 × 768, 1024 × 768, 768 × 1024, 390 × 844 and 360 × 800. Wide tables scroll inside their panels. These tests do not rule out every clipping or interaction issue.
- The SQLite browser run recorded an initial 401 on the unauthenticated workspace check and 503 responses from the tenant entry endpoint when tenancy was disabled. The PostgreSQL fixture exercised the tenant paths separately. No Microsoft, mail, AI provider or AWS operations were run.

## Files and reproduction

Frontend files touched include index.html, src/main.tsx, src/Tenants.tsx, src/Access.tsx, src/Enterprise.tsx, src/Commercial.tsx, src/style.css and src/tenants.css. New shared modules are src/Console.tsx, src/Register.tsx, src/WorkspaceTools.tsx and src/console.css. Vite refreshed dist. The repository had no Git metadata. The audit used a source snapshot. Concurrent changes to tenant provisioning and company configuration were preserved and included in the final build. No backend source, schema, live records or deployment configuration were edited by this work.

New evidence includes docs/console-review.md, docs/frontend-verification.md, docs/route-matrix.csv and docs/visual. Browser and fixture scripts are under tools. reference.mjs, recheck.mjs, reference-pages.mjs and tokens.mjs collect public demo evidence. comparison.mjs generates the local gallery and matrix. The other scripts run the isolated UI checks. Historical baseline builds are private local artifacts. Run the following from the project root with Chrome and the project dependencies installed. The PostgreSQL fixture expects free loopback ports 55432 and 18766 and PostgreSQL 19 binaries, or a QA_PG_BIN override. The SQLite fixture uses 18765. Do not substitute a live server.

```powershell
npm.cmd run build
.venv\Scripts\python.exe -m unittest -v backend.test_crm backend.test_enterprise backend.test_commercial backend.test_access
.venv\Scripts\python.exe -m tools.console_fixture
.venv\Scripts\python.exe -m tools.isolated_pg after test
node tools/comparison.mjs
```

## Open work

A separately authorized Coordinator, secure role switching, centrally published console layouts, expanded action and field security, new reporting relationships, extended task states, more approval rules, portal identities, governed AI tools, live events and unavailable business indicators require approved server work. The UI provides no simulated substitutes. Local filtering and pagination operate on loaded records. CSV exports use the original server scope. Bulk selection supports copying IDs. The redesign does not provide all requested chart types, editable workflow graphs, full record timelines or a complete record-action menu. Public email verification and external integrations were not exercised. The results support local evaluation only.
