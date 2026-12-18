# LAYA CRM operations guide

## Deployment and environment

From D:/LayaCRM use Python 3.11, Node.js 22 or newer, Docker Desktop and PostgreSQL client utilities. The tested Windows setup uses PostgreSQL 19 client tools with a Docker PostgreSQL 16 database.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd ci
npm.cmd run build
.\start.ps1
```

The startup script preserves the database volume, generates .env if needed, starts the database and serves the compiled site on [loopback](http://127.0.0.1:8010). The default host database port is 15432. Windows reserved the previous 55432 port. Use CRM_DB_PORT to change it. Stop a foreground service with Ctrl+C. Use docker compose stop database to stop PostgreSQL while keeping the volume.

For local TLS, use `.\start.ps1 -Https` to run the application on port 8443. It generates a 30-day self-signed loopback certificate under .local. No trust-store changes are made. Use a trusted certificate and verified hostname before entering real credentials. Run a single application worker per development instance. Keep HTTP and HTTPS sessions separate.

| Variable | Use |
|---|---|
| POSTGRES_PASSWORD | Docker database password in .env. Preserve it with the existing volume. |
| DATABASE_URL | PostgreSQL connection URL using postgresql+pg8000. Provided by start.ps1. |
| CRM_TENANCY | Set to 1 for multi-organization operation. |
| CRM_BOOTSTRAP | First installation only. The alternative is the local platform-bootstrap.key file under .local. |
| CRM_PRIVATE_DIR | Persistent service key and encrypted backup storage. Defaults to .local/private. Protect it from unrelated users and the web server. |
| CRM_ENCRYPTION_KEY | Stable Fernet key from secure storage. Without it, the app creates service.key on first encryption. Retain it independently of backups. |
| CRM_PUBLIC_URL | Public origin used in email links. Set the exact trusted HTTPS origin before enabling mail. |
| SECURE_COOKIE | Set to 1 on HTTPS. This rejects HTTP requests including untrusted proxy requests. |
| CRM_SUPPORT | Optional support contact shown to users. |
| QA_PG_BIN | Path to PostgreSQL utilities for isolated tests or when pg_dump and pg_restore are absent from PATH. |

Build the container using `docker build -t layacrm:acceptance .`. Supply a database URL, CRM_TENANCY=1, secure credentials, persistent private storage writable by UID 10001, and a trusted TLS configuration. The default container command listens on 8010 with proxy headers disabled. Bind its port to loopback for local evaluation. Configure HTTPS directly or explicitly configure a trusted proxy boundary in the deployment before enabling secure cookies. The current Compose definition runs only the database. A public production host was not provisioned.

## Architecture

```mermaid
flowchart TD
    P[Platform administrator] --> C[Control plane]
    C --> L[Plans, licenses, codes and audit]
    C --> Q[Encrypted email outbox]
    Q --> W[Background worker]
    W --> G[Gmail over STARTTLS]
    A[Organization administrator] --> S[FastAPI authentication and session routing]
    E[Employee PWA] --> S
    B[Business dashboards] --> S
    X[Customer and vendor portals] --> S
    S --> L
    S --> R[License, role, profile and record checks]
    R --> T[Transaction scoped tenant role]
    T --> D[(Shared PostgreSQL tables with row security)]
    C --> K[Encrypted backup storage]
```

PostgreSQL has three logical areas. The public schema retains the original installation. laya_control contains platform identities, routing, tenants, licenses, mail, security, recovery and audit events. laya_shared contains tenant records. Application requests resolve a server-side token, select an active license, enter the tenant role and set the transaction-local organization UUID. Composite foreign keys and row security constrain shared records. The privileged service connection and migration process require additional hardening before external operation.

| Migration | Application change |
|---|---|
| 001 | Existing shared model tables, company settings and documents, control routing, tenant foreign keys and row policies |
| 002 | Plans, licenses, activation tokens, account protection, service credentials, queue, events, schedules and recovery metadata |
| 003 | Employee grants, timestamped attendance and mobile reports |
| 004 | Immutable related-record links with organization-scoped foreign keys |
| 005 | Organization-scoped operations journal and stock, finance, payroll and service workflow records |
| 006 | IT asset details on tenant records, with unique device tags and serial numbers per organization |
| 007 | Asset profiles, attachment storage, print queue and persistent QR identifiers |
| 008 | Attendance shift targets, work modes and dated attendance requests |

Startup also adds the public-registration marker, organization name, issue time and delivery tracking ID to registration jobs. Pre-existing tenants retain legacy rights. Plan changes are deliberate. New registers do not silently expand previously granted modules. Back up an existing installation before applying migrations. Revert a failed migration by restoring the pre-change backup into an isolated database and rolling the service back to its corresponding build.

## Provisioning, licenses and delivery

1. Use Platform administrator login. Only an uninitialized database offers bootstrap setup. Create the platform administrator there, then sign in.
2. In the central console review plans, modules, dates, seat limits, branches and document storage. Use Organizations to create an independent company and its administrator. The unique organization code is also used for sign-in.
3. A transaction saves the organization, license and initial administrator and queues the activation notice. An unavailable email service leaves a pending message. Resending replaces the old key. No raw activation key is returned by the organization creation API.
4. The administrator follows the link, verifies the single-use key, accepts terms and sets a password. Organization keys expire in 24 hours. Employee and recovery keys expire in 30 minutes. Use /org/{code}/login for subsequent access.
5. Organization administrators configure company details, departments and employees. Create the first MD for business operations. The MD controls business roles, access profiles and policies. Use the role matrix as the demo reference. Customer and Vendor are restricted identities in the account directory. They see only their assigned records. Giving a record to a portal identity shares its title, status and due date.
6. In Employee App Management select employees, features, shift and optional check-in radius. Release sends activation notices. The employee sets an organization password. This invalidates prior sessions. Suspension and revocation invalidate access. Review location exceptions before exporting hours. The Excel payroll input excludes incomplete and pending shifts.

For trial registration choose **Create new organization**, enter the legal organization name and select **Send code**. The CRM uses its fixed Gmail account as both sender and recipient. The API returns a delivery receipt. The invitation is bound to the organization name and expires after 24 hours. If delivery is pending, check Email Manager before requesting another code. To resume, enter the same name, choose **I already have a code**, paste the code and choose **Continue setup**. A code request alone creates no workspace. Launching a workspace invalidates other outstanding invitations for that name.

This registration path uses the central mailbox as the initial administrator email. Its trial is limited by the active FREE_TRIAL plan. The older public-invite endpoint also requires the public registration flag. Platform Invitations uses the central mailbox and grants legacy lifetime access. Use the main organization wizard for subscription-controlled onboarding with a distinct company administrator email. These other activation emails and employee resets retain their own recipients.

Only the platform administrator can manage service email. Email Manager hides the mailbox, host and port. Use a 16-character Gmail App Password on the trusted HTTPS form. Test connection then save configuration. Sending a test email is a separate external action. Encrypted credentials and encrypted pending message bodies depend on the service key. Gmail STARTTLS uses port 587. Transient failures schedule retries with increasing delay. Refused recipients require intervention. Inspect uncertain delivery before manually retrying it. Provider acceptance is distinct from inbox receipt. Never put passwords or keys in screenshots, source control, chat or test fixtures.

## Backup and recovery

Backups are encrypted files in the private backups directory. Keep an independent protected copy of the encryption key and the database credentials. Use an external schedule to copy verified archives off-host. Configure the built-in daily database schedule and retention in the platform console. Monitor failures, free space and the worker heartbeat.

* For a tenant, create and verify a backup, suspend the original workspace and confirm its exact code during restore. Verification exercises the restore in a rolled-back transaction. The account ID set must still match. Restore preserves current employee identities, membership, grants, directory, access changes and audit logs. Validate settings and module rights before reactivation. A different tenant ID is rejected.
* For a full environment, decrypt the selected archive in a private recovery environment with the matching Fernet key. Recreate the required PostgreSQL roles including laya_workspace_v1 and restore into a fresh database with pg_restore --no-owner --exit-on-error. Keep delivery disabled while verifying the restored queue. Validate migration rows, tenant counts, policies, files, sessions and sign-in boundaries before an authorized traffic cutover. The web console verifies the archive structure and does not perform a destructive whole-instance overwrite.
* The local pre-migration PostgreSQL dump under .local/backups is a separate private development snapshot. It was validated by listing its archive contents. Keep this file protected. Automatic service backups use encryption.

## Employee web app and tests

Run npm.cmd run build. Serve the compiled site over trusted HTTPS, sign in through the organization link and open Employee app after activation. The web manifest and service worker enable an installable web workflow on supporting browsers. Cache use is limited to same-origin static assets. Login, employee records and punches need an online connection. The location prompt occurs at punch time when required. The mobile-client directory contains Android and iOS projects. Run mobile-client/build-debug.ps1 using Docker Desktop to build artifacts/LAYA-Employee-debug.apk. Enter the trusted HTTPS origin reachable by the device on first launch. The Android debug signature was verified. Test on physical devices before release. The iOS source requires macOS, Xcode, signing and device testing.

Run the following commands from the project root in a separate PowerShell process. The test runner uses disposable PostgreSQL clusters on loopback. The role and responsive tests require Chrome. Use demo alone for the two-hour interactive session. The container check creates and removes a dedicated test network, database and application container.

```powershell
.\.venv\Scripts\python.exe -m tools.isolated_pg demo
.\.venv\Scripts\python.exe -m tools.isolated_pg accept matrix test enterprise
.\.venv\Scripts\python.exe -m tools.isolated_pg after pages roles ops ops-ui
.\.venv\Scripts\python.exe -m tools.container_check
.\.venv\Scripts\python.exe -m tools.evidence
$env:CRM_TENANCY='0'
.\.venv\Scripts\python.exe -m unittest -v backend.test_crm backend.test_enterprise backend.test_commercial backend.test_access
```

The evidence command requires a running CRM at port 8010 and the saved browser reports. Its input files contain synthetic identities. Use [interactive API documentation](http://127.0.0.1:8010/docs) or [the schema snapshot](api-v1.json). Requests that change data need the X-Laya header set to web and the appropriate session cookie. Use the platform login for control-plane calls and company-login for tenant calls. See [acceptance review](enterprise-acceptance.md) for verified scenarios and limits.

## IT asset register

Sign in as the managing director or a business user with IT assets access. Open **Delivery & support > IT assets**. Group buttons separate offices and rental pools within the same organization. Branch and record permissions still determine which records each person can see.

- **Summary** combines individual devices with remaining quantities by group and type. Stock faults are included in stock. Repair and retired counts appear when present. Software seats are counted separately.
- **Devices** lists tagged devices and their custodians. The CRM record owner controls access and can differ from the physical custodian.
- **Balances** stores quantities with no individual IDs. Choose **Tag unit** to deduct a unit and create a device together. Select the original stock category before changing its status. Use **Add asset** for additional purchases or a new opening balance.
- **Licenses** shows live and available seats for each software product.
- **All records** retains list, board and calendar views. Use the page search for serial numbers, user names, models and locations.
- **Excel** includes a detail sheet and an aggregated summary. CSV carries the details. Both include all permitted records across groups. Notes access controls network addresses, account names, comments and remarks. Never enter passwords or secrets into free text.

Verify changes with the isolated ops and ops-ui tests. Browser examples use fictional data in [desktop](visual/assets-1440.jpg) and [mobile](visual/assets-390.jpg) views.
