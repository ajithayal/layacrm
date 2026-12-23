# Laya CRM asset hardware review

Local verification on 22 December 2026. No production release or Git publication.

## Where to work

- Asset Inventory → All records shows permitted active devices, balances and licenses. Deleted assets stays separate. The empty device list now links to both views for users with restore rights.
- Add New Asset or Update → Components supports component details, multiple entries with serial and slot sequences, duplicate, remove, replace, scan, Excel intake, totals and history. Apply components stages the changes. Save asset commits them.
- Settings → Asset Configuration controls categories, subcategories, groups, component types, field definitions, rules, ordering, visibility, units and serial uniqueness. Existing sticker settings and legacy fields remain available.
- Import & Export Center → Excel templates supports seven workbook choices. Download a new workbook after a schema change. Preview the changes before confirming. Keep IDs and versions for updates. Empty cells retain previous values.
- Asset Inventory → Component search and Reports → Hardware reports provide search, filters, sorting, detail links and 19 reports. Export downloads the whole permitted report, independent of the on-screen filter.
- The new management screens require the existing Asset Manager or MD role and the relevant IT asset rights. They do not grant broader access to employees or administrators. Export requires separate permission.

## One database location

The existing PostgreSQL database holds the asset record, profile, files, configuration and parts. The read-only view laya_shared.asset_register combines each parent with its details, custom values, components, history and deletion state. Use the application for writes. An authorized database administrator can run the following read-only query in pgAdmin on the local laya database. This includes deleted records.

```sql
BEGIN READ ONLY;
SELECT set_config('laya.tenant', id::text, true)
FROM laya_control.tenants WHERE slug = 'layatech';
SET LOCAL ROLE laya_workspace_v1;
SELECT * FROM laya_shared.asset_register ORDER BY deleted, asset_id;
COMMIT;
```

The live read returned 138 distinct IDs, all archived. They comprise 112 devices, 22 balances and 4 licenses. The archive log records the latter 26 on 22 December at 15:40 IST. The work did not restore any inventory, populate live hardware rows or change user accounts. A pre-change database backup is retained outside version control. The archived devices have no newly entered component records. No serial numbers were inferred from manually entered specifications.

The new asset_components table uses tenant and component IDs, a parent foreign key, a version and a tenant-scoped serial key. Configuration, per-asset values, versions, import batches and events use the existing asset_store. Snapshot and storage accounting include component rows. Access to the view uses the database caller's permissions and the selected tenant. It is intended for authorized database staff. The application enforces additional role and record checks.

## Acceptance evidence

The Playwright MCP connector was unavailable. The installed Playwright package drove Chrome against the local application build and a rollback-only copy of the workspace. Test accounts used isolated credentials. A second fixture retained the archived state. Database and permission assertions used authenticated requests alongside the browser checks.

| Requested scenarios | Verification and outcome |
| --- | --- |
| 1–4 | Created a category, created a required Server field, refreshed the designer and checked different fields for Printer, Laptop and Server in Chrome. Missing required values were rejected in the backend test. |
| 5–9 | Saved 2 CPUs, 16 memory modules, 24 SAS HDDs and 2 power supplies. Verified 44 installed parts, 32 cores, 512 GB RAM and 98,304 GB raw HDD. Two 1 TB NVMe drives separately totalled 2,048 GB raw. |
| 10–11 | Located one HDD by serial, opened its parent, replaced the HDD and verified the former serial, replacement, service entry and 44 installed parts across 45 part rows. |
| 12–16 | Requested all seven workbook variants, checked category-specific columns and combined workbook sheets, imported a new server with two parts, updated one serial and rejected repeated import and duplicate serial across assets. |
| 17–19 | Verified Server → Laptop → Server custom value retention through the API. Archived a fixture device, checked exclusion from current rows and export data, retained historical replacement data, then restored and verified 45 linked rows. |
| 20–21 | Confirmed blank manufacturer and capacity cells preserved values. A new required Server field produced missing-field report entries. |
| 22–23 | A new Python application process read the saved schema, custom value and component from a disposable database. A second tenant could not see the configuration or part. Employee requests for configuration read, update and reports returned 403. |
| 24 | In the populated fixture, All records and the inventory report agreed on 140 rows. Dashboard equipment and license totals matched 264 units and 235 seats. These are isolated verification counts. |
| Empty inventory | A second Chrome run opened the archive link and verified Restore was available without invoking it. The current report contained zero rows. |
| Other checks | All 19 report responses succeeded. Chrome downloaded nonempty XLSX, CSV and PDF files for the hardware report. Checked horizontal page width at 390 and 820 pixels, with desktop workflow at 1440 pixels. Six backend tests passed. Type checking and the production build passed with a bundle-size warning. The local server returned HTTP 200 and matched the new build. Unauthenticated schema access returned 401. |

## Scope still to verify

- The original in-app browser session was inaccessible. The live database was queried read-only after the schema extension. All asset writes in QA were isolated.
- Physical barcode scanners, camera behavior, all field types and rule combinations, every report in each format, very large imports, and a complete backup restore with populated hardware data were not tested.
- The designer manages metadata fields alongside existing core fields. Core identifiers and the original purchase, assignment and sticker controls retain their established validation. Category defaults extend existing controls. Conditions use stable field keys. Calculations use two keys and one arithmetic operation. Repeating fields currently support lists of text values. Binary files remain in the asset form and are omitted from workbook columns.
- Service ticket references appear in the asset's service history. Automatic synchronization with an external service-call system was not verified. The workbook import has limits of 12 MB and 10,000 rows per sheet. Add Multiple supports 500 per batch, and another batch can be added to the same asset.
- The local verification folder contains the browser logs, test harness and screenshots. Keep it private and out of Git. The repeatable tenant regression is in backend/test_tenants.py.

## Change inventory

- Modified backend files — asset_navigation.py, asset_profiles.py, assets.py, main.py, recovery.py and test_tenants.py.
- Modified frontend files — AssetPage.tsx, AssetWork.tsx, Assets.tsx, assetNavigation.ts and main.tsx.
- New backend files — hardware.py, hardware_books.py and part_catalog.json.
- New frontend files — Hardware.tsx, HardwareDesigner.tsx, HardwareFields.tsx, HardwareHub.tsx and hardware.css.
- Added this review and a local pgAdmin helper at tools/asset_register.sql. SQL files are ignored by the repository. The query above is also included for portability.
- No source files deleted. AGENTS.md already contains the development and Git approval rules and is unchanged.
