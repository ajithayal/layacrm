# Laya CRM | Server Manager and Power Automation

Local implementation review · branch `main` · simulation only

The production workspace has not been updated. No real hardware, shutdown, startup, external email or printing was used in QA. Existing workspace routes and the two primary tabs are unchanged. See [the existing gateway guide](server-manager.md) for adapter requirements.

## Implementation and release checks

| Phase | Local result | Outstanding work |
| --- | --- | --- |
| 1. Layout | Scoped CSS, lazy loading, existing shell, collapsible section navigation and full screen controls | Complete accessibility and empty-fleet checks |
| 2. Dashboard | Filterable counts from permitted servers, cached readings, dated history and unknown/stale states | Independent reachability diagnosis, uptime, traffic and full alert trends |
| 3. Inventory | Table, cards, sort, filters and columns saved per user in this browser, selection, pages, asset exports and 12 detail tabs. Existing create/import forms handle Server devices. Link means configuring an existing inventory record. | Dedicated registration presets, removal of configuration, server-side paging and large-fleet performance |
| 4. Configuration | Eight responsive steps, saved revisions and timestamp, inline errors, draft and validation, scoped iDRAC duplicate check | Activation requires further gates. Draft completion is indicative only. |
| 5. Monitoring | Operator opt-in read-only worker, per-revision request and pause, saved times, CPU, RAM, storage, temperature and watts where returned | Device tests, legacy iDRAC7 fallback, other hypervisors beyond VMware, configurable retention and long-duration testing |
| 6. Manual control | Review and dry simulation only | Approval, workload and backup checks, dispatch, verified outcome, group operations |
| 7. Schedules | Persisted simulation proposals, recurrence, separate reviewer controls and cancellation. Default input time zone Asia/Kolkata. Cron and excluded dates use UTC. | Calendar, edits, skip, dispatch, retry, timezone-aware recurrence, independent approval end-to-end |
| 8. Infrastructure | UPS settings and last sample, outlet mapping, gateway role assignment | Physical PDU, gateway registration and heartbeat, device approval and synchronization |
| 9. Automation | Dependency editing and order review, UPS simulation using synthetic charge/runtime and recovery, dry-run plans | Drag-and-drop sequence and general rule editor, unattended execution and recovery |
| 10. History and messaging | Recent checks, downloadable validation report, notification readiness and existing CRM audit events | Delivery channels, incident assignment, delivery and execution logs, production acceptance |

## Storage and API

No schema migration is needed. The existing tenant-scoped asset_store keeps configuration and encrypted credentials under their existing keys. New server-samples, server-monitor and server-last keys are suffixed with the original asset record ID. The latest 288 numeric observations per device are kept across configuration revisions. Charts show the latest 48 available values in the selected period. An existing revision without a saved timestamp has no recorded save time. No asset, user or credential backfill is required.

- POST /api/v1/assets/servers/overview/batch reads up to 50 authorized IDs. The dashboard refreshes cached data only. Each device still requires individual authorization and database reads.
- PUT /api/v1/assets/servers/{rid}/monitor requests or pauses monitoring for a validated revision. A change to the server configuration invalidates the request. Polling is best effort and sequential.
- POST /api/v1/assets/servers/{rid}/scenario evaluates hypothetical readings without calling a device or storing an automation rule.

## Staging and rollback

1. Use an isolated database and approved test endpoints. Back up PostgreSQL and the protected service key separately. Verify a restore before any production rollout. Build the existing production image with SERVER_ADAPTERS=1 for optional adapter libraries. Keep the prior image tag.
2. Deploy the matching API and frontend together in staging. Leave monitoring disabled. Set management policy only for approved per-tenant asset endpoints in LAYA_SERVER_TARGETS as described in the existing guide. Verify certificate trust and SSH host keys.
3. The optional compose.monitor.yaml overlay uses the production image and web.env. Supply the same protected CRM_ENCRYPTION_KEY through the secure runtime environment. Do not generate another key. Use a private config/monitor.env with LAYA_MONITOR_TARGETS as a JSON array of objects containing tenant UUID, asset record number and authorized actor employee number under keys tenant, asset and actor. Start with an empty array and keep the profile off until explicitly approved. Restrict outbound traffic at the host. The worker imports the CRM application and needs its normal startup environment.
4. Validate a test server and request monitoring in Live Monitoring. Once separately approved, start the optional service with `docker compose -f compose.production.yaml -f compose.monitor.yaml --profile monitor up -d --no-deps monitor`. Check that fresh timestamps arrive. Missing readings are not evidence of a powered-off machine.
5. To roll back, pause requests, stop the monitor service with the same Compose files and profile, then redeploy the previous matching API and frontend image. Preserve the extra keys and all history. Restore backups only after separate approval. No restore or production rollout was performed here.

## QA evidence

The isolated fixture described in [server-manager-validation.md](server-manager-validation.md) used a disposable PostgreSQL database, Edge and mock controller/OS responses. Tests cover both routes, 22 internal navigation choices, 12 detail tabs, saved filters, CSV and Excel downloads, eight steps, revision conflict, invalid fields, draft reload, report download, dry run, UPS outage and recovery scenario, schedule submission/cancellation, rejection of self-approval and employee reads, and one worker collection with duplicate suppression. Viewports included 1366, 1920, 1440, 820 and 390 pixels. The dark theme was checked by applying the app theme attribute. This does not verify every action at every resolution.

The local artifacts under .local are excluded from Git. See sm-dashboard.png, sm-power.png, sm-dark.png, sm-wizard.png, smui-test.log and smui-build.log. The existing large bundle and FastAPI test-client deprecation warnings remain. Compose syntax was checked without resolving external environment files. Containers were not deployed.

## Files for review

This pass updated src/AssetWork.tsx, src/main.tsx, src/ServerManager.tsx, src/serverManager.css, backend/server_manager.py, backend/server_probe.py, tools/tenant_fixture.py and tools/server-wizard.mjs. It added backend/server_monitor.py, compose.monitor.yaml and this file. No tracked files were removed. AGENTS.md was preserved. The working tree also contains earlier uncommitted server, gateway, navigation and delivery pipeline changes. Review all of them before staging.
