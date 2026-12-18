# Laya CRM

Run locally from D:/LayaCRM with Docker Desktop running. Use `./start.ps1` and open [LAYA CRM](http://127.0.0.1:8010). To use the TLS development server run `./start.ps1 -Https` and open the local HTTPS origin on port 8443. The default PostgreSQL host port is 15432.

For a new multi-tenant deployment, use Platform administrator login and First-time setup. The platform administrator provisions licensed organizations. Each company administrator activates their account before creating employee accounts and the first managing director. Existing installations keep their credentials.

To request an invitation, choose **Create new organization**, enter the organization name and select **Send code**. Only the central Gmail mailbox receives the code. To use an existing invitation, enter the same organization name and choose **I already have a code**. The code expires after 24 hours. Automatic delivery requires the platform administrator to configure **Email Manager** over trusted HTTPS.

* [Current acceptance report and remaining work](docs/enterprise-acceptance.md)
* [Setup, architecture, backup, recovery and verification](docs/enterprise-operations.md)
* [Test accounts and permissions](docs/role-matrix.md)
* [API schema](docs/api-v1.json)

For a fresh checkout, install Python 3.11+ and Node 22+, then run the following before startup.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd ci
npm.cmd run build
```

The startup script starts PostgreSQL in Docker and runs FastAPI on the host. Keep .env private and retain it with the Docker volume. To stop a foreground run use Ctrl+C and then docker compose stop. Rebuild after changing the frontend. Run API tests with `.\.venv\Scripts\python.exe -m unittest backend.test_crm` in a fresh process.

The MD can add employees and review the latest 100 audit events. MD and CEO have company scope, Management has branch scope, Manager has department scope within a branch, Team Leader has team scope and Team Member sees their own work. Leave records have additional privacy checks. Use consistent branch and team names.

See [the implementation report](docs/IMPLEMENTATION.md) for organization management, commercial handoffs, review policies, current limitations and test instructions. See [the SRS matrix](docs/traceability.csv) for outstanding requirements.


### Local account configuration

Configure CRM_MAIL_SENDER in the server environment before enabling Gmail delivery. Store the app password using the platform email settings. For a local installation, the server also reads the sender from the ignored .local/crm-identities.json file. The guarded live reset utility requires this file with the expected account identities. Example with placeholder addresses only:

    {"sender":"mail@example.org","owners":["admin@example.org","md@example.org"],"platform":"platform@example.org"}

Keep live credentials, databases and local identity files outside version control.
