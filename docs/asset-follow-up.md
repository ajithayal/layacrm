# Laya CRM · Asset Management follow-up

Local work on main, based on 051c504. [Initial review and route inventory](asset-lifecycle-review.md) records the preceding tests for onboarding, issuance, intake, CSV validation, approval routing, archive exclusion, purge guards, legacy QR links and employee repairs. Those earlier results are separate from this pass.

## Results and fixes

- Assign previously saved the custodian while leaving the device in stock. A change of department triggered a transfer event even on a first assignment. Assign now sets Live, and selecting a directory employee at handover updates the date and status. Explicit staff handovers require a linked active employee and Live status on save. Location-only moves remain possible. First custody and later transfers have separate history events. The original failing case is in transfer.log. See transferNew.log and visibility.log for the passing reruns.
- Label bundles previously read only imported parts. Device exports now also include installed accessories from existing components for records with the required permissions. Matching nonempty serials are deduplicated. The child's QR retains the parent link.
- A single saved field could replace earlier draft work. The form editor now resumes a versioned set, publishes it together or discards it. It checks the schema revision before publication. Authorized read-only historical values include retired files, conditional fields and component attributes. Visibility rules continue to apply.
- Company settings now groups Asset Governance, Mail Setup, Delivery Monitor and Audit, with links to existing branding and permission controls. Platform Admin has separate service status and a dashboard alert preference. No delegated employee mailbox was added to the platform account.
- Business messages had no consumer for pending events. A separate opt-in worker records a durable claim, checks workspace and mailbox policy, renews provider grants, checks sender identity, and retries eligible failures up to four total attempts. Ambiguous submissions require review. The worker stays off by default, including in the QA app. Provider references include [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Gmail sending](https://developers.google.com/workspace/gmail/api/guides/sending), [Microsoft OAuth](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) and [Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0).

## Chrome verification

Local QA at http://127.0.0.1:18927/org/cedar/login and /org/ocean/login. Files named below are private local evidence under `.local/asset-lab`. All records are synthetic. Tests span successive builds. The last change affected assignment and was verified by targeted Chrome reruns and the full backend suite and frontend build. The 69-route sweep preceded that change. Browser checks combine visible actions with API assertions where indicated.

| Role | Screen or route | Scenario and expectation | Observed | Result | Evidence |
|---|---|---|---|---|---|
| Asset Manager | All nine visible groups | Every permitted destination should open without a page alert, missing heading or horizontal page overflow | 69 distinct destinations at 1360, 820 and 390 px. Inventory reload, keyboard selection, back and forward worked at both narrower widths | Pass | desktopFinal.log, tabletFinal.log, mobileFinal.log, routes.json, tablet-inventory.png, mobile-inventory.png |
| Asset Manager | #it/settings/asset-configuration | Resume and publish multiple fields together, reject stale changes, discard a draft | Two fields published in one version, stale request returned 409, discarded draft stayed unpublished | Pass | multi.log, form-draft.png |
| Asset Manager | Categories & Forms and asset details | Preserve historical fields under existing rules | Subcategory and reusable section saved. Retired RAM value persisted after edit. Conditional readback respected rule. PDF download matched original bytes. Retirement included API steps | Pass | extraSchema.log, filetest.log, conditional.log, retired-file.png, retired-part.png |
| Asset Manager | All Assets → device details | Install, replace and retain component history | RAM replacement and accessory persisted after reload | Pass | component.log, replace.log, replaced.png |
| Asset Manager | Assign asset → Transfer asset → #it/issue/transfer-return | First assignment, later transfer, return and stable identity | BATCH-005 had Assignment then Transfer and returned to stock with original QR key | Pass | transferNew.log, transfer.png |
| Employee and Asset Manager | #menu/ess-assets-asset-details | Employee sees the assigned device only during custody | BATCH-006 appeared on mobile, disappeared after transfer, and was returned to stock | Pass | visibility.log, employee-handover.png |
| Asset Manager | #it/inventory/all-assets → Deleted Assets | Archive two devices together and restore them | Both IDs and QR keys were preserved | Pass | bulkcheck.log |
| Asset Manager | Reserved, Maintenance, Rental, RMA, Audits | Persist state changes, including standby and inspections | 19 saves with successful responses and corresponding table entries | Pass | workFinal.log, rental.png, warranty.png |
| Asset Manager | Floor, Rack, Network, IPAM, Integrations, SOP | Persist placement, connections, dependencies and register entries | 23 more saves including manual discovery and monitoring states. No equipment was contacted | Pass | workFinal.log |
| Asset Manager | #it/reports/hardware-reports | Each report opens and exports on tablet | 19 CSV downloads, Excel and PDF for complete inventory. Nonempty files and headings checked, no page overflow | Pass | reportFinal.log, reports-tablet.png |
| Asset Manager | Print selected → A4 | Include an installed accessory and two copies with correct links | Browser verified both previews. Independent PDF decoder matched four symbols to the original parent URL | Pass | bundle.log, bundle.png, verifybundle.log |
| MD and Customer | Projects & service → Tickets and customer portal | Resolve customer ticket and accept feedback | Started, resolved and rated from separate sessions | Pass | resolve2.log, feedback.png |
| Company CRM Admin | Company settings | Open all four tabs and follow branding link | Navigation, back and tablet width checked | Pass | adminTabs.log, governance-Mail.png, governance-Delivery.png |
| CRM Admin, Asset Manager, Manager, Team Leader, Coordinator, Employee, MD, Customer and Ocean Asset Manager | Profile or My Profile | Sign in separately, save and restore approval preferences | Nine workspace sessions confirmed saved state through the API | Pass | rolesFinal.log |
| Platform Admin | My Profile | Keep platform mail separate | Dashboard opened, preference persisted and was restored | Pass | adminTabs.log, rolesFinal.log, platform-profile.png |
| Providers, hardware | Real mail, physical printers, device integrations | Confirm real-world delivery and calibration | Simulated mail, local files and register entries only | Not tested | No live dispatch |

## Automated checks and recovery

- Six tests passed with `python -m unittest -v backend.test_tenants tools.test_it_sheet`. The tenant integration test includes offline checks for both providers, renewed grants, changed sender, throttling, retry exhaustion and ambiguous submission. The PostgreSQL worker check used mocked dispatch. Another tenant could not claim the message, an early retry was skipped and the accepted event was not replayed. See backend.log.
- `npm run build -- --outDir .local/asset-lab/dist` passed TypeScript and Vite. See build.log. The main bundle is about 908 kB before compression. The build warns about chunk size. The test client reports a dependency deprecation.
- Restored the QA dump to a disposable clone. Matched 58 records, 19 employees, 134 asset store rows, 3 components, 7 mobile reports, 2 archived records, 485 audit entries and 59 contributor rows. Compared record identity, version, stage and archive flags. Zero orphan references in the three checked relationships. Verified rollback and removed only the temporary clone and dump. The dump's unsupported transaction_timeout setting was omitted for this local restore. See backup.log.
- No schema migration, changes to role grants or live records, credential changes, live mail or deployment. All 112 previously deleted live devices were left alone. New settings and drafts use existing stores. No edits to AGENTS.md.
- For rollback, stop the isolated QA instance, preserve current work, and rebuild the prior revision separately against a verified database copy. Keep business dispatch disabled. Review pending and uncertain events before any restart of sending. Do not roll a live database back to a test snapshot. Check newer drafts for compatibility before using the earlier editor.
- Remaining limits include physical print and scan quality, live OAuth and inbox delivery, actual infrastructure integrations, custom role configurations, and exhaustive historical bookmarks and error states. The route sweep tests navigation. It does not exercise every possible action combination. No arbitrary approval chain designer was added.

## File inventory

Modified backend files are asset_flow.py, asset_profiles.py, delivery.py, hardware.py, saas.py and test_tenants.py. New backend files are business_queue.py and queue_checks.py.

Modified frontend files are AssetFlow.tsx, AssetPage.tsx, Hardware.tsx, HardwareDesigner.tsx, Platform.tsx, StickerDesigner.tsx, Tenants.tsx, hardware.css and main.tsx. Updated docs/asset-lifecycle-review.md and added docs/asset-follow-up.md. No deleted files.

Proposed commit subject is **Fix asset handovers, preserve form history and verify accessory labels and notification retries**. Exclude the private lab, evidence, provider credentials and generated files.

## Personal inventory columns

The previous picker only added optional columns to a fixed table. Its selection was lost after reloading. The Columns dialog now supports search, multi-select, field ordering, cancel, restore defaults and save. The database stores ordered field IDs for the authenticated user inside the existing tenant-scoped asset_store. No schema change or inventory copy is required. The server filters profile fields by record access and listing settings independently of saved preferences.

Chrome used the synthetic Cedar Asset Manager at 1366 x 627, 820 x 844 and 390 x 844. The chooser listed 103 fields for that account. An eight-column layout persisted after reload and independent sign-in. The Ocean account retained its separate defaults. Select all fields, row selection, cancelling and restoring defaults passed. See columnsFinal.log, columns-desktop.png, columns-saved.png and columns-390.png in the private QA evidence folder. The six backend tests and TypeScript/Vite build passed. No production rollout was performed.

Additional modified files are backend/asset_navigation.py, src/Assets.tsx, src/DeviceTable.tsx, src/assetNavigation.ts and src/device-table.css. This change also updates backend/asset_profiles.py, backend/hardware.py, backend/test_tenants.py and src/main.tsx in the earlier list. The new component is src/InventoryColumns.tsx. The full pending worktree has 21 modified files, 4 new files and no deletions. AGENTS.md already contains the supplied instructions and is unchanged.

## View Asset only

The latest request limits the support-style design to the existing asset viewer. The CRM shell, main navigation, inventory, category management, employee portal and Add/Edit layouts were left as found. The screenshots show the existing QA workspace navigation. No production deployment, changes to live records, printing or external mail were performed.

### Implementation

- The detail route still uses the existing asset key. Its profile shows the stored photo when present, the existing QR, identifiers with copy buttons, assignment, status and warranty. Desktop uses an internal profile menu. Small screens use an asset section selector.
- The default overview includes warranty status, age from purchase date, accessible repair ticket count and last recorded service or ticket update. Purchase, hardware, authorized components, network, software, warranty and AMC, assignment, service, upgrades, movements, documents, activity and sticker actions reuse existing data. Missing dates, costs, images or other records are not inferred. The license section uses explicit links only. Costs are not calculated from unstructured notes.
- Repair Status shows actual public ticket activities and the current ticket status. It supports switching tickets and posting the authorized updates already supported by the repair queue. A new read endpoint, GET /api/v1/assets/{rid}/repairs, checks the existing tenant, license, issuer rights, record scope, Notes permission and archive rules. It does not return private ticket notes. It queries existing mobile_reports. Updates still use POST /api/v1/assets/repair-queue. The repair workflow vocabulary is unchanged. No schema changes or migrations.
- The editor previously treated a copied initial object as a user change. Cancellation now compares the field values. A real change still triggers the discard prompt.
- This pass modified src/AssetPage.tsx, backend/asset_profiles.py, backend/test_tenants.py and this report. It added src/AssetView.tsx and src/assetView.css. No deletions. AGENTS.md was already up to date. Earlier pending changes remain in place. Full uncommitted worktree after this pass has 21 modified and 6 new files.
- Proposed commit subject is **Add a scoped asset profile and repair history to View Asset**.

### Verification

All interactive writes used synthetic records in the isolated QA database on port 18927. Private evidence is under .local/asset-lab, excluded from Git.

| Check | Result | Evidence |
|---|---|---|
| Chrome desktop | All 15 authorized sections opened for the QA Asset Manager, no page overflow, previous search restored on Back | viewFinal.log, asset-overview.png |
| Tablet and mobile | 820 and 390 px repair views fit the viewport. Mobile section selector changed to warranty | viewFinal.log, view-820.png, view-390.png |
| Repair history | Employee created a second repair. Asset Manager switched tickets, started work, waited for the user, resumed, resolved and closed. Closure persisted after reload | viewTicket2.log, asset-waiting.png, asset-repairs.png |
| Edit and cancellation | Assignment, serial and warranty readback passed. Unmodified cancel did not prompt and modified cancel discarded only after confirmation | viewTicket.log through warranty, viewFinal.log |
| Hardware and photograph | Replacement part matched its upgrade event. Uploaded QA image matched after reload and document preview opened | viewPhoto.log, view-parts.png, view-documents.png |
| QR and report | Independent software decoding matched the selected device key. Five-page PDF included tag, serial, both statuses and a ticket comment | viewDecode.log |
| Access and build | Employee repair-list request denied. Cross-tenant read denied. Six backend tests and TypeScript/Vite build passed | viewTicket2.log, view-backend.log, view-build.log |

The test harness initially used an obsolete employee submit label. It was corrected to use Send to Internal IT and the scenario passed. The build still reports a large JS chunk. No physical print or live rollout. The wider brief's inventory, category, financial, hardware-transfer and ticket-workflow redesigns are outside this view-only change. There is no new Waiting for Parts transition or simulated diagnosis/testing activity. Waiting for user was the actual waiting state exercised.

## Laya Tech local Asset View release · 24 December 2026

The owner subsequently authorized the detail screen only on the laptop's port 80 service. The installed shell and inventory matched a rebuild of 3047d9b (index-DaiIQ1F5.js and index-DWv0XxL8.css). The service worker differed only in line endings and was left in place. A normal full-tree build includes other work and must not be used to reproduce this selective release.

- Run `python tools/build_layatech_view.py` from the repository with the installed dependencies to create a local build. This does not install it. The helper uses the original entry for other workspaces, add, direct edit and sticker routes. Only an authenticated layatech asset detail opens the revised screen. Review the pinned baseline before any future rollout.
- Published index-COzw8w79.js and its dependencies to the laptop and switched dist/index.html after file checks. Prior static files remain available. The previous entry is in `.local/layatech-view-20261224-111547/rollback.html`. To roll back this release, verify the installed version and prior files, then restore that entry atomically. No database rollback is needed.
- The running server could not be restarted. The detail-only build reads the existing authorized issuer repair queue, filters by exact record ID and selects the needed fields in the browser. The server returns the authorized queue for this operation. The new single-device endpoint and pinned workspace check are tested locally and not running on port 80. Use the scoped endpoint when that backend is released. No schema changes or asset writes were made.
- Six isolated tests, full project type check and targeted build passed. The build still warns about bundle size. In the existing Asset Manager session all 15 sections opened at 639 px, with no horizontal page overflow or browser errors. All 24 visible main menu entries matched the prior list in order. The QR image loaded, the inventory return and reopen controls worked and the same device opened after refresh. Desktop repair navigation worked at 1366 px and the mobile selector worked at 390 px. There were no tickets for this device. No fresh password test, live ticket changes, prints, or physical scans.
- Additional source for the local build is tools/build_layatech_view.py. The pinned workspace check and tests are in backend/asset_profiles.py and backend/test_tenants.py. The compatibility reader is in src/AssetView.tsx. No files removed and AGENTS.md unchanged.

## Laya Tech local Asset Manager follow-up

This replaces the detail-only release on the local port 80 service. The server was restarted and the scoped repairs endpoint is registered. The selective build uses tools/build_layatech_assets.py and the 3047d9b shell. It loads the current internal Home for layatech, including shared profile and settings code. Review the baseline before reuse. The local entry is index-fYyFrZLK.js. To revert both frontend changes, check the installed entry and retained files, then atomically restore .local/layatech-assets-5hd0nvhh/rollback.html. The intermediate build is backed up under .local/layatech-assets-pp4nil9d/rollback.html. No schema changes.

Chrome at 1366 × 720, signed-in Asset Manager. Navigation checks covered 69 distinct routes across 24 authorized menus. Counts by menu follow.

| Menu | Routes | Menu | Routes |
|---|---:|---|---:|
| Dashboard | 3 | Asset Inventory | 10 |
| Asset Requests | 1 | Issue, Transfer & Return | 4 |
| Service Desk | 2 | Vendor RMA | 1 |
| Rental & Standby | 2 | QR & Barcode Studio | 3 |
| Warranty & AMC | 4 | Software Licenses | 2 |
| Audits | 2 | Stock Rooms | 1 |
| Sites & Locations | 4 | Employees & Custodians | 2 |
| Network Topology | 6 | Floor Plans | 1 |
| Rack Designer | 1 | IPAM | 3 |
| Reports | 6 | Alerts & Notifications | 3 |
| SOP & Knowledge Base | 1 | Integrations | 2 |
| Import & Export Center | 3 | Settings | 2 |

Checked all 15 detail sections, column dialog, add/edit/assign/transfer and cancellation, QR preview verification and subnet calculation. Asset requests had no HTTP errors in the reviewed logs. Separate authentication failures and rate limiting were recorded. After the tooltip fix, refreshed inventory and verified the separator and signed-in role. Six isolated tests passed and the selective TypeScript and Vite build passed with a size warning. Navigation coverage does not establish every action or permission. No live transaction submissions, external integrations, physical scans or print jobs were tested. Full browser write coverage on the selective build remains pending.

## Laya Tech profile and asset brochure verification

The signed-in Asset Manager opened My profile & password and confirmed that the form has two password inputs. A fresh organization sign-in within ten minutes is required. Password writes and QR setting saves were exercised only in isolated tests. The live settings view showed Asset ID locked and eleven optional fields. Offline labels are readable by anyone with the sticker and must be regenerated after a field change. Existing printed labels retain their original content.

The browser displayed QR verified and downloaded a four-page asset PDF. Software decoding of the first page returned Asset ID, Category, Manufacturer, Model and Serial number with no URL. The PDF included image content and all four pages had text within page bounds. No physical print or phone scan was performed. Other roles were not individually browser-tested for these changes.
