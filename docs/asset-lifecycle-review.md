# Laya CRM · Local asset lifecycle review

This is the initial review. See the [follow-up verification](asset-follow-up.md) for updated implementation, coverage and remaining limits.

Worktree D:\LayaCRM on main at 3047d9b. The earlier snapshot bee9dcb was a reference only. The changes in this review are local and uncommitted. No deployment or changes to the live company database, credentials, SMTP accounts or printers were requested for this phase.

## Reproduction and data model

- In Chrome, an MD report retained the synthetic QA-ARCHIVE line after another session archived it. The live workspace response had already excluded it and the specific report export returned 403. Reload cleared the row. The defect was stale browser state. Overview, inventory and report views now revalidate on focus, visibility and periodically while open. A dialog pauses background refresh. This is eventual refresh, with a 30-second timer. See baseline.log, archive.log and legacy.log.
- A 400 × 64 test image on a 50 × 25 mm label retained its aspect ratio with the old default. The reported distortion was **not reproduced**. Code review found incomplete bounds checking when moving wide elements. The editor now offers placement, size, fit, locks and undo. See baselineLogo.png, label.png, labels2.log and decode.log.
- One row in tenant-scoped records owns the record ID, asset_key, stage, version, asset JSON, asset_profile and asset_history. archived_records controls active visibility. The asset_register projection remains read-only. asset_components keeps the existing parent relationship. A device, balance or license uses the existing register. All Assets lists individual devices. All records intentionally retains the combined register including balances and licenses.
- mobile_reports holds the existing employee request, receipt and support state. The employee key is the beneficiary. Requester, approver, reserved device ID and issued ID are preserved separately in details. Existing review, operation, record source, contributor, audit and document histories remain independent. Manager review uses the common decision handler. A direct IT repair uses the existing support state machine without managerial review. Customer tickets remain in the external portal.
- asset_store keeps scoped metadata and events for reservation, versioned settings, drafts, hardware field values, label revisions, governance, contacts, encrypted provider grants, business notification records and retention evidence. No second inventory, migration, user provisioning or role reassignment. Existing PostgreSQL tenant context, license checks and action checks remain in force.
- Onboarding and permanent deletion start disabled. Manager direct and mapped TL/Coordinator requests require authorized employee access. Only an eligible MD with Delete and Restore can request permanent removal. The 90-day default retention has a 30-day minimum. Confirmation requires the tag, reason and current version. Linked history, custody, records and dependencies block removal. Normal Delete remains recoverable.
- Company settings adds Asset Governance, Mail Setup, Delivery Monitor and Audit. Branding and role assignments continue in their existing controls. Form publishing and label publishing have separate switches. New work email settings do not replace the sign-in address. The issuer service identity is separate from the approving manager. Business events never use the activation sender.

## Real browser evidence

Chrome ran against http://127.0.0.1:18927/org/cedar/login and /org/ocean/login with synthetic logins in separate sessions. Evidence names below are relative to the ignored local folder `.local/asset-lab`. Keep that directory private. Only the report belongs with source changes. The following checks span successive local builds. Some scenarios combine the visible UI with direct API assertions in the same signed-in test session.

| Role | Browser route or control | Scenario | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| Company CRM Admin | Company settings | Enable rules, configure simulated mail | Company-scoped settings | Saved, version advanced, monitor visible | Pass | admin.log, mail-final.png |
| Asset Manager | #it/settings/asset-configuration | Firewall field and draft | Publish after resume | Saved, resumed and published Site circuit | Pass | fire.log, builder.png |
| Asset Manager | #asset-new → #it/inventory/all-assets → #it/reports/asset-reports | Firewall create, edit and compare | One ID and export | ID 56, revised title in report and API export | Pass | fire.log |
| Asset Manager | #it/settings/asset-configuration → device details | Retire field | Historical value visible | QA-CIRCUIT-700 still displayed read-only | Pass | version.log, retired.png |
| Asset Manager | #it/inventory/all-assets | CSV dry run and confirm | Row error and no preview write | Bad row 2 rejected, preview delta zero, saved ID 59, export contained it | Pass | csv.png, csv.log through import, smoke.log for export |
| Team Leader | Team asset requests | Mapped and missing manager | Hold until decision, block missing mapping | Queue empty until approved, missing mapping reported | Pass | admin.log, request.png |
| Team Coordinator | Team asset requests | Rejected request | Never ready for issue | No entry in issuer queue | Pass | admin.log, decision.png |
| Manager | Team asset requests | New hire | Direct to issuer | Approved request reached queue | Pass | direct.log, direct.png |
| Asset Manager | #it/issue/issue | Stock reservation and conflict | Issue once | Reserved 55, issued, second attempt refused | Pass | reserve.log, reserved.png |
| Employee | #menu/ess-assets-asset-acknowledgement | Accept handover | Only assigned person | Confirmed receipt, assigned device in My Assets | Pass | issue.log, serviceTest2.log |
| Ocean Asset Manager | #it/dashboard/overview and #it/reports/asset-reports | Check parity | Assigned device counted once | One live, zero stock, OCEAN-001 in report | Pass | ocean-overview.png, ocean-report.png |
| Employee / IT | #menu/ess-assets-asset-details → #it/service/internal-repairs | Direct repair | No review and visible resolution | IT received and resolved, employee history confirmed | Pass | issue.log, finalRepair.log, mobile-final.png, it-final.png |
| Customer / other tenant | #menu/c05-15 and Support Tickets | Customer isolation | Customer ticket independent | Portal request persisted on reload, internal endpoint 403, different tenant excluded | Pass | smoke.log, issue.log, customer-ticket.png |
| Asset Manager | #it/issue/transfer-return | Return after repair | Retain evidence | Device 1 in stock, Transfer history present | Pass | reserve.log |
| MD / Asset Manager | #it/inventory/deleted-assets, Reports and Overview | Archive in another session | No stale report, restore same identity | Focus cleared report, export refused archived ID, count 54 → 53 → 54, old QR opened | Pass | archive.log, deleted.png, legacy.log |
| MD / Asset Manager | Deleted Assets | Purge policy | Only eligible synthetic record | Unauthorized 403, recent and linked 409, unlinked QA-PURGE 200 | Pass | archive.log |
| Asset Manager | #it/qr/label-designer → bulk print | Logo and QR, default and batch | Readable 50 × 25 mm and A4 labels | Single SVG, PNG and PDF. 50 unique links over two A4 sheets, 30 and 20. Selected URL matched | Pass | labels2.log, decode.log, label.png |
| Asset Manager | #stickers and #asset/{key} | Older links | Open intended view | Labels and BATCH-001 opened including refresh | Pass | legacy.log, legacy.png |
| Manager / Admin | Mail Setup → Delivery Monitor | Approval and unavailable sender | Save approval, no substitute sender | Simulated success and disconnected state, original sender retry succeeded once, duplicate 409 | Pass | admin.log, monitor.png, disconnected.png, retry2.log, retry.png |
| Ocean Admin / employee | Mail Setup → Issue | Separate service identity | Send only via configured service | Service event simulated for the beneficiary | Pass | serviceTest2.log, service-monitor.png |
| Admin, IT, MD, Manager, TL, Coordinator, Employee, Customer, Ocean IT | Profile → Contact & mailbox or My Profile | Preferences | Persist own settings independently | Approval and issue preferences saved and restored through UI, API values checked | Pass | rolecheck.log, finalRoles.log, adminPreference.log |
| Platform Admin | Platform administrator login | Keep control plane separate | Platform dashboard only | Dashboard, Organizations, License Manager visible | Pass | platform.png, rolecheck.log |
| Platform Admin | Personal mailbox | Platform profile | Separate platform-only settings | No new platform mailbox panel implemented | Not tested | No tenant mailbox attached |
| Asset Manager | #it/inventory/all-assets | Keyboard and history | Tab, Enter, back, forward | Available → All Assets → Available | Pass | mobilewalk.log |
| Hardware | Printer or physical scanner | Calibration and printed QR | Physical test | No hardware dispatch or scan authorized | Not tested | Digital verification only |
| External providers | HTTPS delegated consent and actual delivery | Gmail and Microsoft 365 | Real delivery | Simulation and mocked provider exchange only | Not tested | provider.log |

Early runs include failed test selectors for the paper picker, CSV download link, customer text, asynchronous preferences and employee avatar. The passing follow-ups use the paper option, link, persisted ticket text, saved preference response and specific avatar. The initial Ocean test seeded stock via API after the issuer page loaded. Reloading the issuer workspace showed the new stock. A second overlapping onboarding request against the same beneficiary was blocked. Retry checks used the independent Ocean fixture.

## Navigation and component matrix

AM denotes Asset Manager. D/M means a desktop menu click at 1360 × 900 and a direct mobile route check at 390 × 845. The test collected the route, heading, visible alerts and page width. The 69 destinations were distinct. These passes cover navigation only. The role scenario table above identifies actual write operations. The component and authoritative data mappings below come from source review, including related write APIs where applicable. All API paths use /api/v1. Every row requires an active tenant, module and permitted view. Tabs are derived from workspace capabilities. Old leaf hashes retain their identities. The duplicate Monitoring tab now reads Monitoring alerts.

Evidence files include routes.json, walk.log, mobilewalk.log and mobile-inventory.png.

| Menu / tab | Hash | Role | Component | API family | Authoritative tables | Additional checks | Test |
|---|---|---|---|---|---|---|---|
| Overview / Overview | `#it/dashboard/overview` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| Overview / Asset Summary | `#it/dashboard/asset-summary` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Infrastructure Health | `#it/dashboard/infrastructure-health` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Sites | `#it/sites/sites` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Buildings | `#it/sites/buildings` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Floors | `#it/sites/floors` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Rooms | `#it/sites/rooms` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Network Inventory | `#it/network/network-inventory` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Connections | `#it/network/connections` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Overview / Discovery | `#it/network/discovery` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Overview / Monitoring | `#it/network/monitoring` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Overview / CMDB | `#it/network/cmdb` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Overview / Configuration History | `#it/network/configuration-history` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Overview / Device Placement | `#it/floor/device-placement` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Overview / Rack Layout | `#it/rack/rack-layout` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Overview / IP Allocation | `#it/ipam/ip-allocation` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Overview / MAC Mapping | `#it/ipam/mac-mapping` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Subnet Calculator | `#it/ipam/subnet-calculator` | AM | AssetWork / Subnet | workspace, local calculation | No additional storage | Notes | Pass · D/M |
| Overview / Expiry | `#it/alerts/expiry` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Maintenance | `#it/alerts/maintenance` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Overview / Monitoring alerts | `#it/alerts/monitoring` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| All Assets / All Assets | `#it/inventory/all-assets` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Available | `#it/inventory/available` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Assigned | `#it/inventory/assigned` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Reserved | `#it/inventory/reserved` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| All Assets / Under Repair | `#it/inventory/under-repair` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Retired | `#it/inventory/retired` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Stock faults | `#it/inventory/stock-faults` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / All records | `#it/inventory/all-records` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Component search | `#it/inventory/component-search` | AM | HardwareHub / Designer | assets/hardware/schema, assets/hardware/reports | records, asset_store, asset_components | Hardware guard and publish policy for edits | Pass · D/M |
| All Assets / Stock Balance | `#it/stock/stock-balance` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Licenses | `#it/licenses/licenses` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Allocations | `#it/licenses/allocations` | AM | Assets / DeviceTable or Register | workspace, records | records, archived_records | View, per-row actions | Pass · D/M |
| All Assets / Warranty | `#it/warranty/warranty` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| All Assets / AMC | `#it/warranty/amc` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| All Assets / Expiring Soon | `#it/warranty/expiring-soon` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| All Assets / Maintenance | `#it/warranty/maintenance` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| All Assets / Excel templates | `#it/exchange/excel-templates` | AM | HardwareHub / Designer | assets/hardware/schema, assets/hardware/reports | records, asset_store, asset_components | Hardware guard and publish policy for edits | Pass · D/M |
| All Assets / Import History | `#it/exchange/import-history` | AM | AssetWork / RegisterImport | workspace, import/IT assets, export/IT assets | records, audit | Create or Export | Pass · D/M |
| All Assets / Exports | `#it/exchange/exports` | AM | AssetWork / RegisterImport | workspace, import/IT assets, export/IT assets | records, audit | Create or Export | Pass · D/M |
| Categories & Forms / Asset Configuration | `#it/settings/asset-configuration` | AM | HardwareHub / Designer | assets/hardware/schema, assets/hardware/reports | records, asset_store, asset_components | Hardware guard and publish policy for edits | Pass · D/M |
| Categories & Forms / Categories & Custom Fields | `#it/settings/categories-custom-fields` | AM | StickerDesigner / Settings | assets/config, assets/jobs/create | asset_store, records | View, settings require Edit and applicable policy | Pass · D/M |
| Requests & Approvals / Main view | `#it/requests/approved-requests` | AM | Handover | assets/handover/queue, assets/handover/{ref} | mobile_reports, records, asset_store | Issuer + Assign + Edit | Pass · D/M |
| Repairs / Internal repairs | `#it/service/internal-repairs` | AM | Repairs | assets/repair-queue | mobile_reports, records | Issuer + Notes, version on update | Pass · D/M |
| Repairs / Service history | `#it/service/service-history` | AM | AssetWork | workspace | records.asset_history | View and Notes | Pass · D/M |
| Repairs / Vendor repairs | `#it/rma/vendor-repairs` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Repairs / SOP Library | `#it/knowledge/sop-library` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Issue & Return / Issue | `#it/issue/issue` | AM | Handover | assets/handover/queue, assets/handover/{ref} | mobile_reports, records, asset_store | Issuer + Assign + Edit | Pass · D/M |
| Issue & Return / Handover | `#it/issue/handover` | AM | Handover | assets/handover/queue, assets/handover/{ref} | mobile_reports, records, asset_store | Issuer + Assign + Edit | Pass · D/M |
| Issue & Return / History | `#it/issue/history` | AM | Handover | assets/handover/queue, assets/handover/{ref} | mobile_reports, records, asset_store | Issuer + Assign + Edit | Pass · D/M |
| Issue & Return / Transfer & Return | `#it/issue/transfer-return` | AM | AssetWork | workspace, assets/{id}/return | records, mobile_reports | Assign and Edit, current version | Pass · D/M |
| Issue & Return / Rental inventory | `#it/rental/rental-inventory` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Issue & Return / Overdue | `#it/rental/overdue` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Issue & Return / Assigned Assets | `#it/custody/assigned-assets` | AM | AssetWork | workspace | records, archived_records | View | Pass · D/M |
| Issue & Return / Custody History | `#it/custody/custody-history` | AM | AssetWork | workspace | records.asset_history | View and Notes | Pass · D/M |
| Labels / Generate & bulk print | `#it/qr/generate-bulk-print` | AM | StickerDesigner / Settings | assets/config, assets/jobs/create | asset_store, records | View, settings require Edit and applicable policy | Pass · D/M |
| Labels / Label Designer | `#it/qr/label-designer` | AM | StickerDesigner / Settings | assets/config, assets/jobs/create | asset_store, records | View, settings require Edit and applicable policy | Pass · D/M |
| Labels / Print History | `#it/qr/print-history` | AM | StickerDesigner / Settings | assets/config, assets/jobs/create | asset_store, records | View, settings require Edit and applicable policy | Pass · D/M |
| Labels / Integration Logs | `#it/integrations/integration-logs` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Labels / Printer Connections | `#it/integrations/printer-connections` | AM | StickerDesigner / Settings | assets/config, assets/jobs/create | asset_store, records | View, settings require Edit and applicable policy | Pass · D/M |
| Reports / Asset Reports | `#it/reports/asset-reports` | AM | AssetReports | workspace, assets/reports/export | records, archived_records, asset_store | View, Export per ID | Pass · D/M |
| Reports / Hardware reports | `#it/reports/hardware-reports` | AM | HardwareHub / Designer | assets/hardware/schema, assets/hardware/reports | records, asset_store, asset_components | Hardware guard and publish policy for edits | Pass · D/M |
| Reports / Employee Reports | `#it/reports/employee-reports` | AM | AssetReports | workspace, assets/reports/export | records, archived_records, asset_store | View, Export per ID | Pass · D/M |
| Reports / Stock Reports | `#it/reports/stock-reports` | AM | AssetReports | workspace, assets/reports/export | records, archived_records, asset_store | View, Export per ID | Pass · D/M |
| Reports / Software Reports | `#it/reports/software-reports` | AM | AssetReports | workspace, assets/reports/export | records, archived_records, asset_store | View, Export per ID | Pass · D/M |
| Reports / Network Reports | `#it/reports/network-reports` | AM | AssetReports | workspace, assets/reports/export | records, archived_records, asset_store | View, Export per ID | Pass · D/M |
| Reports / Physical Verification | `#it/audits/physical-verification` | AM | AssetWork | workspace, assets/{id}/work | records, asset_store | Work capability and Edit + Notes to write | Pass · D/M |
| Reports / Audit History | `#it/audits/audit-history` | AM | AssetWork | workspace | records.asset_history | View and Notes | Pass · D/M |
| Deleted Assets / Main view | `#it/inventory/deleted-assets` | AM | ArchiveList | archive, records/{id}/restore, assets/{id}/purge | archived_records, records, asset_store | Restore, purge restricted to MD | Pass · D/M |

## Supplementary permission and route trace

| Entry | Roles | Frontend | API | Authoritative tables and scope | Verification |
|---|---|---|---|---|---|
| #asset-new and #asset/{key} | AM, MD or authorized CRUD profile | AssetPage / HardwarePanel | records, assets/{id}, assets/draft | records, asset_components and asset_store. Check row rights, ownership, version, feature access | Firewall, legacy links |
| Team asset requests dialog | Manager, Team Leader and designated Coordinator | TeamRequests | assets/team, assets/team/{ref} | mobile_reports and memberships. Scoped by active grant, branch and department, team for non-managers and mapped reviewer | admin.log, direct.log |
| My Assets | Released employee with module access | EmployeeDesk / PersonalAssets / Handover | mobile/assets, mobile/receipt/{ref}, mobile/service, mobile/history | records and mobile_reports. Current user as assigned recipient | issue.log, finalRepair.log |
| Support Tickets | Customer | PortalShell / Tickets | portal/request, workspace | Own customer records only | smoke.log |
| Company settings | Company CRM Admin | Governance | governance, governance/provider, governance/service, governance/retry | asset_store, audit. Company admin only, tenant version lock on policy | admin.log, retry2.log, serviceTest2.log |
| Contact and mailbox | Signed-in workspace user | ContactPanel / MailboxResult | work-mail, work-mail/connect, work-mail/complete | Separate per-user business keys in asset_store, authenticated account, allowed provider and domain | Preferences and provider mocks only |
| Platform dashboard | Platform Admin | Platform | platform/login, platform | Separate control-plane sessions | platform.png |
| Additional tabs | Authorized views only | AssetDecisions, shared registers, PersonalAssets | assets/requests/pending and history, existing workspace APIs | Same underlying mobile reports and registers. Effective permissions still apply to people, vendors, purchasing, contracts, inventory, customer tickets and cross-module shortcuts | Code review, full role-by-role click coverage pending |

## Test scope and recovery

- The local TypeScript check and Vite production build wrote only to the QA build directory. The main chunk was about 904 kB minified, exceeding the 500 kB warning threshold. The normal port 80 service was left on the previous build. Both local roots returned HTTP 200.
- Six tests passed across backend.test_tenants and tools.test_it_sheet. The tenant test now includes company governance, stale policy detection, scoped preferences and denial of non-test simulation. A TestClient deprecation warning remains. See backend.log and build.log.
- Provider identity and sealed refresh storage used an in-process HTTP mock for Gmail and Microsoft 365. Correct identities were accepted and mismatches rejected. No real OAuth exchange, remote message or physical print job ran. Implementation references include [Google web server authorization](https://developers.google.com/identity/protocols/oauth2/web-server) and [Microsoft delegated authorization](https://learn.microsoft.com/en-us/graph/auth-v2-user).
- The business outbox is tenant-scoped and keyed by request and event. The monitor distinguishes disabled, disconnected, unverified, blocked, pending and simulated states. The approved manager remains the sender. A bounded manual retry uses the same address pair. The retry test produced one event at attempt 2, then blocked a duplicate. Device issue uses a separate service identity. The first run of the service preference selector matched two labels on the Admin screen. The dialog-scoped rerun proved that saving personal preferences leaves company policy unchanged.
- A final isolated dump and restore into a second temporary PostgreSQL database compared tenant ID, record ID, QR key, version, lifecycle state and archive membership for every record, then rolled back a version change in the clone. Counts matched at each step. The PostgreSQL 19 dump required removing its unsupported transaction_timeout SET line only from the disposable restore input. The source database was unchanged by that check. See backup.log.

| Table | QA source | Clone | After rollback |
|---|---:|---:|---:|
| records | 58 | 58 | 58 |
| employees | 19 | 19 | 19 |
| asset_store | 31 | 31 | 31 |
| asset_components | 0 | 0 | 0 |
| mobile_reports | 7 | 7 | 7 |
| archived_records | 2 | 2 | 2 |
| audit | 314 | 314 | 314 |
| record_contributors | 58 | 58 | 58 |

The archive, component and mobile asset-reference orphan queries returned zero. The fixture had no individual component rows, so component recovery still needs a populated test.

**Rollback**. Keep the live server on its previous build. Stop only the isolated QA listener on 18927 if needed. Preserve this worktree and the ignored QA evidence. No migration needs reversing. For a later release rollback, first take a fresh backup, verify restoration in a separate instance, switch both frontend and backend to the previous approved build and recheck login, inventory and QR links. Retain new metadata keys. Avoid reverting inventory by overwriting current data from an older dump. Permanent purge is irreversible in the application. Only synthetic purge was exercised.

## Local Git handoff

- Modified project rules in AGENTS.md.
- Modified backend files in backend/ are access.py, asset_navigation.py, asset_profiles.py, handover.py, hardware.py, main.py, mobile.py and test_tenants.py.
- Modified frontend files in src/ are AssetWork.tsx, EmployeeDesk.tsx, Handover.tsx, Hardware.tsx, HardwareDesigner.tsx, HardwareFields.tsx, HardwareHub.tsx, StickerDesigner.tsx, assetNavigation.ts, labels.ts and main.tsx.
- New files are backend/asset_flow.py, backend/business_mail.py, src/AssetFlow.tsx, src/assetFlow.css and docs/asset-lifecycle-review.md. No deleted files.
- Proposed commit subject is **Unify asset workflows, refresh archived views and add scoped business notification controls**.
- No Git state changes for this phase. Exclude .local, credentials, test databases and generated artifacts. Obtain a separate approval before any repository update, release, real send or physical dispatch.

## Open items

- **Delivery**. Actual provider delivery, automatic retry scheduling, token renewal and dispatch monitoring are incomplete. Outside simulation a valid event remains pending. The existing activation worker never processes it. No production mail or authentication changes have been applied.
- **Governance**. Platform Admin remains separate and has no new personal mailbox controls. Branding, role assignment and related permissions remain in the existing management screens. The new panel does not consolidate all those editors. The current approval route covers the mapped manager flow with existing approval controls, not an arbitrary multi-level policy designer.
- **Forms and lifecycle**. Draft and publish operate on individual field definitions. Full multi-field draft management and readback for retired conditional fields, files and component values are incomplete. Retired standard fields are read-only when permitted. Existing accessory, standby, replacement, attachment, transfer, maintenance, section, subcategory and reusable field group paths have not all received end-to-end verification.
- **Regression**. The AM menu matrix is a navigation sweep. Other role sessions covered their relevant workflows. Exhaustive legacy bookmarks, all possible custom role bindings, tablet widths, every keyboard and error state, customer ticket resolution and feedback, every report and all bulk actions remain unverified.
- **Labels**. The tested dimensions and software QR decoding do not establish thermal hardware calibration, printed scan reliability or every mixed-format bundle. The reported original distortion could not be confirmed on the sample used.
