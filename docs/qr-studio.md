# Laya CRM QR Studio local verification

The Laya Tech release runs locally on port 80. The original QA labels and links point to a temporary local test database that has since been removed.

## What changed

The existing studio provided permanent device keys, presets, drag controls, label exports, print jobs and an information-only QR option. The updated studio adds ten horizontal views under the same navigation, a component toolbox, auto arrangement, a property label, redo, a versioned library, bulk assignment, camera and image scanning, keyboard lookup, activity history, background registration, protected field selection, A5 and custom sheet sizing and calibration.

New QR images encode plain text starting with Asset ID. The label selection overrides the organization defaults. Missing values are skipped and public values longer than 80 characters are abbreviated. Anyone with a copy can read that snapshot, even after token rotation. Reprint after changing fields or data. The CRM scanner looks up the first line and checks permissions for protected details. Existing authenticated links remain available through Open. Revocation and rotation affect links only. Reapply edited templates to update assigned snapshots.

## Data and recovery

Device identity stays in records.asset_key. Assigned layouts live in records.asset_profile.label. Templates and snapshots use existing asset_store settings and labels/version keys. Tenant-scoped qr/token, qr/event and qr/generate entries refer to the original device or job. No second inventory or credential store was introduced. The optional tools/qr_indexes.sql.in migration adds a partial unique rotation-token index and a recent-event index. It was executed twice inside one disposable cluster. No live migration, backup or restore was performed. Deployment needs a separate approved backup and recovery rehearsal, including checks for orphan record references. Roll back only these two newly created indexes if necessary. Preserve tenant data and tokens. Do not roll back to a release that ignores revocation while relying on that behavior.

Registration processes up to 20 devices per transaction. The UI selects at most 250 per batch. Each chunk rechecks the session, permissions and versions. If interrupted, refresh, preview the missing IDs and confirm again. Existing registrations are skipped. Job state persists, but interrupted jobs do not resume without a fresh preview.

## Evidence

- TypeScript and isolated Vite build passed. Bundle size warning remains.
- Six Python tests passed including tenant boundary, duplicate registration, stale assignment, token rotation, revocation and background job isolation checks.
- Chrome opened all ten views. Designer, templates, bulk, print and scanner were checked at 1440, 820 and 390 CSS pixels. Tested named template save and reload, archive, restore, default assignment, edit, two-device application, new-category registration, authorized link, image scan and keyboard input.
- An employee could read the assigned test device, had no update button and received an unavailable response for a spare. A simulated camera stream and intercepted two-page browser print passed. No hardware dispatch occurred.
- Two 50 by 25 mm PDF pages decoded to distinct references. A separate calibration PDF measured 50 by 25 mm.
- Local evidence is in .local/qr-proof. Use tools/qr-studio.mjs only via tools.isolated_pg laya-demo with QA_ITSM, QA_NAVIGATION, QA_QR_STUDIO set to 1, QA_UI_PORT 18831 and QA_BUILD_DIR pointing to a separate Vite build.

## Outstanding

Physical phone, webcam, USB reader and printer checks, actual HTTPS host validation, all-role verification and high-volume interrupted-job testing remain open. The organization administrator currently has project-only rights unless additional rights are explicitly granted. Customer or administrative permissions were not expanded. Assignment last scan is derived from the recent 500-event window. The registered column uses record creation time for legacy assets. Support and return actions use existing request screens and may require selecting the device there.
