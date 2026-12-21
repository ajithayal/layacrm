# Laya CRM navigation and acceptance notes

## Navigation contract

MainLinks renders the single vertical list of main menus in each workspace. ModuleNav provides keyboard focus with arrow keys, Home and End, plus horizontal scrolling. PageActions separates commands from destinations. A menu with one destination opens it directly. The IT list is built only for the authorized IT workspace. The general portal, partner portals, employee self-service and platform console keep their own menus.

The server supplies licensed registers, actions, self-service access and the asset workspace capabilities. The operating profile and each record's actions still gate writes. Employee device views use mobile/assets. Inventory, tickets, procurement, HR, roles and reports share the existing records and APIs.

Asset Managers can update, delete and restore IT assets in their own workspace, subject to license restrictions. Delete asks for confirmation and moves the record to Asset Inventory → Deleted assets. Restore returns the same record, QR link and assignment to active inventory. The employee portal hides archived devices. This permission does not extend to other registers or grant approval rights.

## Route compatibility

| Entry point | Current destination |
| --- | --- |
| #IT%20assets and asset summary bookmarks | IT workspace overview |
| #asset-new and the legacy new-asset directory command | Asset inventory editor when Create is granted |
| #asset/{key} | Existing device details when the record is visible |
| #asset/{key}?edit=1 | Update the existing device when Edit is permitted |
| #it/inventory/deleted-assets | Recoverable IT assets when Restore is permitted |
| #stickers | QR & Barcode Studio, generate and bulk print |
| #menu/{id} | Authorized registry or employee shortcut. Shared views keep their original bookmark IDs |
| #menu/ess-assets-my-assigned-assets | Employee's assigned equipment only |
| #personal-assets/{section} | Personal asset sections in the company workspace |
| #it/{group}/{view} | Licensed IT menu and selected horizontal tab |
| #Company%20settings?section=Branding | Company settings, Branding |
| #Role%20management?section=Assignments | Access management, when the section is permitted |
| #platform/{name} | Platform console for an authenticated platform administrator |

## IT menu map

The table combines observed routes across authorized profiles. Each hash is the first destination for a profile with full IT coverage. Another profile can start on a different permitted tab. Entries with just one destination have no extra tab.

| Main menu | First route | Observed destinations |
| --- | --- | --- |
| Dashboard | `#it/dashboard/overview` | Overview, Asset Summary, Infrastructure Health |
| Asset Inventory | `#it/inventory/all-assets` | All Assets, Available, Assigned, Reserved, Under Repair, Retired, Stock faults, All records, Deleted assets |
| My Assets | `#it/mine/overview` | Overview, My Assigned Assets, Asset Details, Support Tickets, Asset Acknowledgement, Asset Issue History |
| Asset Requests | `#it/requests/request-new-asset` | Request New Asset, Asset Replacement Request, Asset Repair Request, Asset Return Request, Approved requests |
| Approvals | `#it/approvals/pending` | Pending, Approved, Rejected, Approval History |
| Issue, Transfer & Return | `#it/issue/issue` | Issue, Handover, History, Transfer & Return |
| Service Desk | `#it/service/all-tickets` | All Tickets, Service visits, Service history, Support queue |
| Vendor RMA | `#it/rma/vendor-repairs` | Direct view |
| Rental & Standby | `#it/rental/rental-inventory` | Rental inventory, Overdue |
| QR & Barcode Studio | `#it/qr/generate-bulk-print` | Generate & bulk print, Label Designer, Print History |
| Warranty & AMC | `#it/warranty/warranty` | Warranty, AMC, Expiring Soon, Maintenance |
| Software Licenses | `#it/licenses/licenses` | Licenses, Allocations |
| Audits | `#it/audits/physical-verification` | Physical Verification, Audit History |
| Vendors | `#it/vendors/vendor-directory` | Direct view |
| Purchase & GRN | `#it/purchase/purchase-requests` | Purchase Requests, Purchase Orders, Goods Received, Invoice References |
| Contracts | `#it/contracts/amc-contracts` | AMC contracts, FMS contracts |
| Consumables | `#it/consumables/inventory` | Direct view |
| Stock Rooms | `#it/stock/stock-balance` | Stock Balance, Stock Requests |
| Sites & Locations | `#it/sites/sites` | Sites, Buildings, Floors, Rooms |
| Employees & Custodians | `#it/custody/assigned-assets` | Assigned Assets, Custody History, Employee Directory, Offboarding |
| Network Topology | `#it/network/network-inventory` | Network Inventory, Connections, Discovery, Monitoring, CMDB, Configuration History |
| Floor Plans | `#it/floor/device-placement` | Direct view |
| Rack Designer | `#it/rack/rack-layout` | Direct view |
| IPAM | `#it/ipam/ip-allocation` | IP Allocation, MAC Mapping, Subnet Calculator |
| Reports | `#it/reports/asset-reports` | Asset Reports, Employee Reports, Stock Reports, Network Reports |
| Alerts & Notifications | `#it/alerts/expiry` | Expiry, Maintenance, Monitoring |
| SOP & Knowledge Base | `#it/knowledge/sop-library` | Direct view |
| Integrations | `#it/integrations/integration-logs` | Integration Logs, Printer Connections |
| Import & Export Center | `#it/exchange/import-history` | Import History, Exports |
| Settings | `#it/settings/categories-custom-fields` | Categories & Custom Fields, Roles & Permissions |

## Acceptance record

- [x] Checked 30 isolated account profiles in Chrome, plus a separate Team Leader fixture. The profiles reuse backend roles with department and permission differences.
- [x] Verified the ordered set of 30 IT main menus for MD, 24 for the IT-only Asset Manager, and employee self-service without management routes.
- [x] Recorded 1,496 role and route observations. Of these, 1,484 included width checks at 1440, 820 and 390 pixels. The remainder cover workspace transitions and history checks. The Team Leader fixture added 26 visits.
- [x] Tested selected tab state, keyboard navigation, refresh and browser history, including the inventory flow. Checked the legacy catalog separately.
- [x] Verified asset drafts, required fields, 19 equipment types, custom fields, documents, editing, assignment, transfer, service, duplicate serial rejection, selected QR scans, PDF, simulated browser printing, CSV import, filters and CSV/Excel downloads.
- [x] Exercised request review, rejection history, simultaneous device issue, acknowledgement, ticket note privacy, task allocation and team access rules.
- [x] Tested all 15 operational record types for persistence and stale revisions. Confirmed that the second tenant could neither write the other tenant's asset log nor download its snapshot. No schema changes were required.
- [x] Ten automated backend tests passed. TypeScript and the production build passed with a bundle-size warning.
- [ ] The static catalog includes 567 labels. There is browser evidence for 285, 36 have bindings without individual click evidence, and 246 have no legacy route. This count includes proposals. Unbound entries are excluded from navigation. No Coordinator account or permissions were invented to exercise that catalog group.
- [ ] Verify every remaining business action, role variation and legacy link. Physical printers and live integrations were not exercised.
- [ ] Discovery, monitoring and connector checks currently record manually supplied results. Configuration history stores encrypted manual snapshots. Scheduled acquisition, automated health checks and automatic backup or restore remain pending. Placement views use recorded coordinates and rack units. Retirement is available in asset status. A full disposal and clearance process remains pending.
- [ ] Obtain approval before repository changes or deployment. The production login and live data were excluded from tests.

## Repeating the checks

Build with `npm.cmd run build -- --outDir .local/nav-dist`. Use the disposable `tools.isolated_pg laya-demo` fixture on loopback port 18811 with QA_NAVIGATION, QA_ITSM and DASHBOARD_SHOW set to 1, QA_BUILD_DIR set to the isolated output and a fresh QA-only LAYA_DEMO_PASSWORD. Wait for the fixture to finish seeding. Keep credentials out of logs.

1. Run `node tools/navigation-actions.mjs` before issuing the QA stock device. Run `node tools/asset-browser.mjs --navigation` with TEST_PASS set to the fixture password.
2. Set LAYA_ORIGIN to the fixture and QA_ITSM to 1 for `node tools/itsm-browser.mjs`. The concurrency check consumes the spare device. Use a fresh disposable fixture to repeat it.
3. Run `node tools/navigation-browser.mjs` with CHECK_WIDTHS set to 1. Run `node tools/navigation-directory.mjs` once normally and again with QA_NAV_EXTRA set to 1.
4. For the separate team check use a new isolated laya-demo run on 18812 with QA_NAV_TEAM and QA_TEAM_ACTIVITY set to 1. It runs its own browser tests and shuts down its test database.
5. Run `python -m tools.isolated_pg test` for tenant isolation. Run the CRM, commercial, access and enterprise unittest modules in separate interpreters.

Local evidence is in the ignored .local/nav-evidence folder. The route map records observed destinations. Visiting a page does not prove that every action on it was tested.
