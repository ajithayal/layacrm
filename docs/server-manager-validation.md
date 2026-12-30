# Server Manager validation report

**Release decision — simulation only.** No live credentials, management ranges, physical hardware or power commands were used. The browser used a disposable loopback PostgreSQL 19 cluster, synthetic tenants, a mock controller and a mock OS. This does not certify PostgreSQL 16 production deployment, device compatibility or real power safety.

| Phase | Evidence | Open gate |
| --- | --- | --- |
| 1. Wizard | Both submenu routes, eight stages, save and refresh, invalid input and stale version tested in Edge | Full accessibility review |
| 2. Redfish | Mocked HTTP reads, system/manager IDs, actions, denied target, authentication failure and external resource rejection | Real firmware, multi-system selection and actual reset privileges |
| 3. OS | Synthetic BIOS matching, missing services, vSphere host, VM state and datastore calculations | SSH, WinRM, vCenter and ESXi end-to-end device tests |
| 4. Credentials | Credential binding and redaction tests, secret omitted from browser save response | Real key lifecycle and trust provisioning |
| 5. Power policy | Dependency cycle, protected device exclusion and no-force plan tested | Real PDU topology and hardware operations |
| 6. Validation | Mock timeouts, permission denial, serial mismatch and browser JSON report download | Notification delivery remains NOT TESTED |
| 7. Testing | Read-only and simulation UI, synthetic shutdown/startup timeout and application health failure tests | No approved live mode |
| 8. UPS | Critical runtime, duplicate suppression, communication failure and stable recovery state tested | Vendor-specific OIDs, live telemetry, notifications and recovery execution |
| 9. Scheduling | Five recurrence modes with croniter installed, holiday exclusion, browser submit/cancel and self-approval denial | Independent reviewer success, dispatch, retries and actual notifications |
| 10. Gateway | Encrypted SQLite reopened without CRM, duplicate simulation and outage suppressed. Compose config and installer syntax valid | Docker daemon unavailable. Container build, host reboot, revocation and automatic history sync pending |
| 11. Activation | Draft through Dry-run Passed tested. No exposed live actions. Employee API denied | Power Tested and Active blocked |
| 12. QA | 18 unit tests passed. TypeScript and isolated Vite build passed. Edge checked 1440, 820 and 390 px. | Full regression, cross-tenant negative matrix, live deployment and restore rehearsal pending |

The build reported large bundles. The local FastAPI test client reported a dependency deprecation warning. Neither caused a failure.

## Repeat locally

Use an isolated QA environment with the optional dependencies in backend/requirements-server.txt and a disposable PostgreSQL instance. Do not use an existing tenant or production connection. Use a generated QA password and temporary private directory. Keep LAYA_SERVER_TARGETS empty. Never enable real mail or printing.

- Unit tests: `python -m unittest backend.test_server_manager`. Cron coverage requires croniter.
- Type check: `npx tsc --noEmit`.
- Isolated build: `npx vite build --outDir .local/srvqa2026/site`.
- Browser: set QA_ITSM, QA_NAVIGATION and QA_SERVER_MANAGER to 1, QA_UI_PORT to an unused loopback port, QA_BUILD_DIR to the isolated build and QA_PASSWORD, QA_PG_PORT and CRM_PRIVATE_DIR to the disposable fixture values. Run `python -m tools.tenant_fixture laya-demo`. The fixture creates and drops only its random qa_ui database. The server probes are replaced in the fixture process.
- Gateway: `docker compose -f compose.gateway.yaml config -q` and `bash -n scripts/install-server-gateway.sh`. These two checks do not install the gateway.
