# Server Manager & Power Automation

## Configuration plan

**Development status** — Read-only configuration and simulation. No customer device, installed UPS model, approved management CIDR or production gateway has been verified. Live operations are unavailable. No production approval is implied by saving a form or a schedule.

| Inventory decision | Current value |
| --- | --- |
| Hypervisor platform | Unconfirmed. Prioritize vCenter and standalone ESXi. |
| UPS make / model / network card | Unknown. Start with UPS-MIB over SNMPv3. Test APC Smart-UPS and SRT after confirmation. |
| iDRAC network | Unapproved |
| Server OS network | Unapproved |
| Hypervisor network | Unapproved |
| UPS network | Unapproved |
| Gateway IP / network | Unapproved |

Keep the endpoint allowlist empty. Do not add the previously mentioned HPC range or CRM host. Verify the allocation and routing for 192.9.60.60 independently. Only add a device after its owner confirms its tenant, asset ID, endpoint, network, expected certificate or SSH host key and service identity.

### Access and data

Use **Asset Management → Server Manager & Power Automation**. Server Manager and Power Automation are the only submenus. The existing scoped asset permissions require Asset Manager or MD, a licensed IT assets module and View, Notes, Value and Edit rights. Schedule approval additionally checks Approve, each target and a different actor.

Existing asset_store tenant isolation and database keys are reused. No new copy of the inventory and no schema migration are needed. Old records have implicit empty drafts. The first save writes server/<record ID> and individually sealed server-secret/<record ID>/<credential name> rows. A simulation proposal uses server-schedule/<record ID>/<job ID> for each target. SQLite gateway tables are initialized idempotently at startup. Keep the CRM encryption key backed up with the protected configuration. Never publish either key, a database dump or a real customer validation report.

### Installation and operation

1. Use an isolated test tenant and an individual Server asset with the correct serial. Keep the application behind HTTPS. Review the installer with the infrastructure owner first.
2. Install optional read adapters in the CRM runtime from the repository root with `python -m pip install -r backend/requirements-server.txt`. Production image builds can opt in with `--build-arg SERVER_ADAPTERS=1`. Verify dependencies in staging. Missing adapters fail closed. The default installation has no approved targets.
3. The CRM performs manual read checks. The separate gateway supports offline simulations and UPS reads from locally provisioned encrypted rules. Neither service should have unrestricted management egress. Restrict both by firewall. No inbound trap listener is enabled.
4. Set LAYA_SERVER_TARGETS to an operator-managed JSON object on the service doing the checks. Each key has the form TENANT_UUID/RECORD_ID/CHANNEL. The channel is idrac, os or ups. Both a matching endpoint and a containing approved CIDR are mandatory. Use the numeric CRM record ID. The following illustrates the format only. Replace every placeholder before enabling an approved device.

```json
{
  "<tenant>/<record>/idrac": {"endpoint":"<ip>:443","networks":["<approved-cidr>"],"ca":"/run/trust/customer.pem"},
  "<tenant>/<record>/os": {"endpoint":"<ip>:22","networks":["<approved-cidr>"],"knownHosts":"/run/trust/known_hosts","keys":{"server-reader":"/run/secrets/server-reader"}},
  "<tenant>/<record>/ups": {"endpoint":"<ip>:161","networks":["<approved-cidr>"]}
}
```

Mount trust files read-only. Use the system CA store or supply a CA bundle through the operator policy. Certificates must cover the configured endpoint. Pin SSH keys independently. Do not place key contents in the wizard. Provision least-privilege service identities. Remote Linux discovery requires Python 3, systemd, readable BIOS serial and a read-only privilege listing. WinRM uses HTTPS. For vCenter put the controller IP in Server IP, the exact managed ESXi host name in Hostname and use port 443. For direct ESXi use the standalone host IP. VMware reads host identity, maintenance, VM state, datastore usage and host power privileges. No VM actions are dispatched.

| Source | Approved destination | Port |
| --- | --- | --- |
| Authorized probe service | Dell Redfish / VMware | TCP 443 |
| Authorized probe service | Linux / Windows | TCP 22 / 5986 |
| UPS monitor | SNMPv3 / NUT with STARTTLS | UDP 161 / TCP 3493 |
| Future gateway integrations | CRM HTTPS / SMTP submission | TCP 443 / 587 |
| Optional future traps | Gateway from approved UPS only | UDP 162 |

5. Complete Basic, iDRAC, OS, Discovery and UPS settings. Save draft at any point. On credential rotation enter a replacement in the appropriate password field. A changed endpoint or account requires a fresh credential. Save configuration before running checks. Power recovery defaults off. Force-off is unavailable.
6. Run Test All Connections. Read every result. HTTP success and advertised reset capabilities do not prove permission to operate power. If identity is wrong, correct the underlying records and repeat the checks. Review the report in the browser or download JSON. Protect the report as infrastructure metadata.
7. A dry run requires matching serials, passing read checks, current power On and a recent validation (10 minutes). It creates a sequence, never sends a command. Notifications remain NOT TESTED. Validated refers to read checks only. Power Tested and Active are blocked.
8. In Power Automation set the UTC start and end of a simulation window, choose individual or multiple servers, define exclusions and submit. The whole window is reserved to avoid overlap. Approve using an independent authorized account. A paused simulation keeps its reservation. Cancel to release it. The CRM stores notice and retry settings but does not send notifications or dispatch jobs automatically.

## API

Use an authenticated CRM session and X-Laya web request header for writes. All paths below are relative to /api/v1/assets/servers/{recordId}.

| Method | Path | Operation |
| --- | --- | --- |
| GET | / | Configuration schema, identity, status, saved credential names and latest validation |
| PUT | / | Save version, stage, values, secrets and finish flag. Omit unchanged secrets. Use the actual base URL without a trailing slash. |
| POST | /check/{mode} | connect, authenticate, discover, permissions, all or simulate |
| GET | /schedules | Scoped simulation list |
| POST | /schedules | Propose action, frequency, targets, version, UTC start/end, optional cron, holidays, retries and advance notice minutes |
| POST | /schedules/{jobId}/{decision} | Approve, Pause, Resume or Cancel |

A draft uses version zero on first save. An errors object maps field keys to corrections. A stale revision returns 409. Missing rights return 403. Reopen after an identity change. No password retrieval endpoint exists.

## Independent gateway pilot

Use a dedicated Linux host outside every shutdown group. Review Docker Compose and run `sudo bash scripts/install-server-gateway.sh` only on an approved pilot host with Docker, Compose and Python 3. The script generates a local key if absent, starts the service and retains the encrypted SQLite state in a named volume. Preserve the key separately. The default gateway is idle. It does not connect to the CRM automatically.

The local command `python -m backend.server_gateway --import-file FILE` accepts a Fernet-encrypted JSON simulation rule under the local gateway key. Provision only reviewed rules using a trusted operator process. Required fields are id, tenant, rid, role Workload, mode simulate, state Approved, matching version and validatedVersion, serial, expires (Unix seconds), action, UTC timestamp slots and values using wizard field names. For offline UPS monitoring provide credentials through the encrypted envelope only. This local envelope is not proof of a CRM approval. Read event history with `docker compose -p laya-gateway -f compose.gateway.yaml exec gateway python -m backend.server_gateway --history`. Never export real credentials. The gateway records simulation events, UPS loss and threshold transitions. It has no live power transport.

## Rollback

Pause active simulations and stop the pilot with `docker compose -p laya-gateway -f compose.gateway.yaml stop`. Preserve the gateway volume and key. Remove operator network approvals, revoke newly provisioned service credentials and return to the previously approved CRM build. No inventory or tenant rows need deletion. Preserve encrypted configuration, audit and backup records. Verify the original asset list and tenant isolation after rollback.

## Remaining acceptance gates

Test real read-only telemetry in a separately approved network with verified certificates, firmware and device models. Confirm APC PowerNet support if UPS-MIB is unavailable. Require independent signed policy delivery, revocation, gateway history synchronization, notification delivery and bounded recovery tests before live operations. Verify maintenance approvals, preflight, explicit startup approval, guest ordering, service health and rollback in staging. Never infer readiness from simulation results.
