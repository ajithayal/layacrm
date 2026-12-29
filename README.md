# Laya CRM

Manage customer relationships, employee services, projects and IT assets in one workspace. This guide covers local development and a two-server installation with Jenkins and Docker.

[Install on AlmaLinux](#almalinux-9-installation) · [Find output files](#output-files) · [Troubleshoot](#troubleshooting) · [Run on Windows](#windows-development) · [Reference](#reference)

## Architecture

![Two paths through Laya CRM. GitHub main feeds Jenkins, which delivers a verified image over SSH. Users reach Nginx and the CRM over HTTPS, with PostgreSQL on a private network.](docs/architecture.svg)

| Connection | What happens | Access |
| --- | --- | --- |
| GitHub → Jenkins | Jenkins polls `main` every two minutes by default and builds the reviewed commit. | Outbound HTTPS from Jenkins |
| Jenkins → production | A restricted SSH key transfers the image. Production checks the commit against GitHub before activation. | TCP 22 from Jenkins |
| Laptop → Jenkins | Administrators use a local SSH tunnel to open Jenkins. | Laptop port 18080 → Jenkins loopback 8080 |
| Users → production | Nginx terminates HTTPS and forwards requests to FastAPI. | TCP 443 → loopback 8010 |
| CRM → database | PostgreSQL stores application data on the production host. | Container network only |

> **Availability:** The application and database share one host. A production host outage affects both. Keep independent backups and rehearse recovery on an isolated machine.

## AlmaLinux 9 installation

Install Jenkins first, then prepare production. Jenkins builds a Docker image from reviewed GitHub `main` commits and transfers it over SSH. Production runs Nginx, the CRM and PostgreSQL 16.

**Use two clean, dedicated x86_64 hosts.** This creates a fresh database. Existing laptop users, assets and uploads require a separate [migration and recovery plan](docs/BACKUP-RESTORE.md). Stop if either host already contains an installation.

| Host | Network requirements | Starting resources |
| --- | --- | --- |
| Jenkins | Fixed IPv4, admin SSH, outbound GitHub and package access | 4 vCPU, 8 GiB RAM |
| Production | Approved IPv4, SSH from admins and Jenkins, HTTPS from authorized networks | 8 vCPU, 16 GiB RAM |

These are sizing suggestions. Allow at least 10 GiB free on each of `/opt` and `/var`, plus capacity for images, data and backups. Keep SELinux enforcing and use one default firewalld zone. Keep a recovery console open during firewall changes.

The example configuration uses `192.9.60.60` and `lyacrm.com`. **192.9.60.60 is outside private IPv4 space.** Confirm allocation and routing with the network owner before using it. Configure internal DNS so the domain resolves to the approved production address on production and client devices. Substitute the approved address and domain throughout if different.

### Installation checklist

Follow the steps in order. Each row links to the commands for that step. The checks describe expected results on your servers.

| Step | Where to run it | Continue when |
| --- | --- | --- |
| [01 · Administrator SSH](#1-set-up-administrator-ssh-on-both-hosts) | Laptop + both consoles | Both fingerprints match and sudo returns `root` |
| [02 · GitHub and settings](#2-prepare-github-and-the-installer-on-jenkins) | Jenkins | The installer matches the reviewed commit |
| [03 · Jenkins and Docker](#3-install-jenkins-and-docker) | Jenkins | The login returns HTTP 200 and the builder is online |
| [04 · SSH and TLS](#4-prepare-production-ssh-and-https) | Production | DNS, key fingerprints and the certificate match |
| [05 · Production services](#5-install-production-services) | Production | The server is waiting for its first release |
| [06 · Pair servers](#6-pair-jenkins-with-production) | Jenkins | Restricted SSH reports `Preflight passed` |
| [07 · Activate releases](#7-approve-the-first-release-and-automatic-updates) | Production + Jenkins | Approval is recorded and the first build succeeds |
| [08 · Verify and back up](#8-verify-the-release-and-backups) | Production + browser | Release IDs match and a verified backup exists |

**Before you begin** — Gather the fixed Jenkins IP, approved production IP, management and user networks, DNS access, trusted certificate chain and matching private key. Confirm outbound access to GitHub, package mirrors and container registries.

Run each block separately. Stop on errors. Keep a console open while configuring SSH and firewall rules. Use [the network checklist](docs/INSTALLATION.md#network-approval) for routing details.

### 1. Set up administrator SSH on both hosts

On the Windows laptop, reuse an existing administrator key or create one when absent. Choose a passphrase when prompted. Only copy the public line ending with the key comment.

```powershell
$key = Join-Path $HOME '.ssh/layacrm_admin_ed25519'
New-Item -ItemType Directory -Force -Path (Split-Path $key) | Out-Null
if (!(Test-Path $key) -and !(Test-Path "$key.pub")) {
    ssh-keygen -t ed25519 -f "$key" -C 'layacrm-admin'
}
Get-Content "$key.pub"
ssh-keygen -lf "$key.pub"
```

On each trusted server console run `sudo -i`. All Linux blocks below use root Bash. Run one block at a time and stop on errors. Use an existing authorized sudo account or create `layaadmin` if absent.

```bash
dnf install -y openssh-server openssh-clients sudo git python3 /usr/bin/curl iproute util-linux procps-ng policycoreutils firewalld openssl ca-certificates nano
sshd -t && systemctl enable --now sshd
getenforce
ip -br -4 addr
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
if ! id layaadmin; then
  useradd -m -U -s /bin/bash layaadmin && passwd layaadmin && usermod -aG wheel layaadmin
fi
```

Record each host fingerprint. Verify the account owner before adding access. Switch to that account with `sudo -iu layaadmin`, then run the following in its shell.

```bash
umask 077
mkdir -p ~/.ssh
chmod 700 ~/.ssh
touch ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
read -rp 'Laptop public key: ' pub
if [[ "$pub" == ssh-ed25519\ * ]] && ssh-keygen -lf - <<< "$pub"; then
  grep -qxF "$pub" ~/.ssh/authorized_keys || printf '\n%s\n' "$pub" >> ~/.ssh/authorized_keys
fi
exit
```

Back in the root shell run `restorecon -Rv /home/layaadmin/.ssh`. Ensure the management source can reach port 22. From the same Windows PowerShell session compare each first connection fingerprint with its console record before accepting.

```powershell
$J = Read-Host 'Jenkins IPv4'
$P = '192.9.60.60'
foreach ($server in @($J, $P)) {
    ssh -t -i "$key" -o IdentitiesOnly=yes -o HostKeyAlgorithms=ssh-ed25519 "layaadmin@$server" 'hostname; whoami; sudo whoami'
}
```

### 2. Prepare GitHub and the installer on Jenkins

Protect `main` in GitHub with mandatory review and restrict pushes. The builder has Docker privileges. Never run untrusted branches on it. For private repositories, provision read-only Git access on both hosts for root using a secure credential helper. The Jenkins job also needs a separate read-only token in `/etc/layacrm/github-token` owned by root with mode 0600 before installation. See [Jenkins configuration](docs/JENKINS.md). Keep credentials out of URLs, shell history and Git.

Use the same reviewed SHA on both machines. Repeat this section on production in step 4.

```bash
(
  set -eu
  umask 077
  repo=https://github.com/ajithayal/layacrm.git
  git ls-remote --exit-code "$repo" refs/heads/main
  read -rp 'Full main SHA independently reviewed on GitHub: ' sha
  test ! -e /root/layacrm-installer
  git clone --single-branch --branch main "$repo" /root/layacrm-installer
  cd /root/layacrm-installer
  test "$(git rev-parse HEAD)" = "$sha"
  install -d -m700 /etc/layacrm
  test ! -e /etc/layacrm/server.env
  install -m600 config/server.env.example /etc/layacrm/server.env
)
```

After a successful SHA check, run `nano /etc/layacrm/server.env`. Use plain `KEY=value` lines without quotes or inline comments. Keep the pinned database image. Fill in these fields on both machines.

| Field | Value |
| --- | --- |
| `JENKINS_IP` | Fixed Jenkins IPv4 seen by production SSH |
| `PROD_IP`, `DOMAIN` | Approved production IPv4 and DNS name |
| `ADMIN_CIDR` | Management source network, including the current SSH client, or a fixed client IPv4 with /32 |
| `LAN_CIDR` | Authorized CRM client IPv4 network in CIDR notation |
| `IP_AUTHORIZED` | Set to `yes` only after network approval |
| `REGISTRY`, `POLL_MINUTES`, `WEBHOOK` | Keep `ssh`, `2`, `no` for GitHub polling and SSH delivery |

### 3. Install Jenkins and Docker

Use the Jenkins console. The installer handles Docker CE, Compose, Java 21, Jenkins LTS, plugins, the build agent and security scanners. The dry run only previews the plan. Check preflight before installation.

```bash
cd /root/layacrm-installer
bash setup.sh --role jenkins --dry-run
bash setup.sh --action preflight --server jenkins && bash setup.sh --role jenkins
```

```bash
systemctl is-active docker jenkins layabuild
docker version
docker compose version
docker buildx version
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/login
ssh-keygen -lf /etc/layacrm/deploy.pub
cat /etc/layacrm/deploy.pub
```

Expect Docker 28 or newer and HTTP 200. If only Buildx is missing, run `dnf install -y docker-buildx-plugin`. Save the **deployment public key** and its fingerprint for step 4. Leave the private key on Jenkins. Recheck admin SSH after the firewall change.

In Windows PowerShell keep this tunnel running.

```powershell
ssh -N -o ExitOnForwardFailure=yes -o IdentitiesOnly=yes -i "$key" -L 127.0.0.1:18080:127.0.0.1:8080 "layaadmin@$J"
```

Open [Jenkins](http://127.0.0.1:18080/login). Sign in as `laya-admin` using the generated password from `/etc/layacrm/admin-password` on the private console. Confirm `laya-builder` is online, the controller has zero executors and the `Laya-CRM` job uses `Jenkinsfile` on `main`. Wait to start the first release.

### 4. Prepare production SSH and HTTPS

Repeat step 2 on production. Confirm internal DNS and copy the single Jenkins deployment public line when prompted. Compare its fingerprint with step 3. Record the final host key line directly from the trusted production console for step 6.

```bash
getent ahostsv4 lyacrm.com
(
  set -eu
  umask 077
  test ! -e /etc/layacrm/deploy.pub
  read -rp 'Jenkins deployment public key: ' pub
  printf '%s\n' "$pub" > /etc/layacrm/deploy.pub
  ssh-keygen -lf /etc/layacrm/deploy.pub
)
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
awk '{print "192.9.60.60",$1,$2}' /etc/ssh/ssh_host_ed25519_key.pub
```

For the default `SSL_MODE=auto`, securely provision a trusted certificate chain and corresponding key in `/root/tls` before running this fresh-host block. Arrange renewal with the issuer. For approved Certbot DNS validation or internal PKI, follow [TLS setup](docs/INSTALLATION.md#prepare-tls-on-production) instead.

```bash
(
  set -eu
  dir=/etc/pki/tls/layacrm
  test ! -e "$dir"
  install -d -m700 "$dir"
  install -m644 /root/tls/fullchain.pem "$dir/fullchain.pem"
  install -m600 /root/tls/privkey.pem "$dir/privkey.pem"
  restorecon -Rv "$dir"
  openssl verify -verify_hostname lyacrm.com -untrusted "$dir/fullchain.pem" "$dir/fullchain.pem"
)
```

### 5. Install production services

Run on production. The installer configures restricted deployment SSH, firewall rules, Docker, PostgreSQL, Nginx, TLS and the backup timer. Keep the approval marker absent.

```bash
(
  set -eu
  cd /root/layacrm-installer
  test ! -e /opt/layacrm
  test ! -e /etc/layacrm/allow-deploy
  bash setup.sh --role production --dry-run
  bash setup.sh --action preflight
  bash setup.sh --role production
)
```

```bash
systemctl is-active docker nginx sshd firewalld layacrm-backup.timer
docker compose version
docker ps
nginx -t
firewall-cmd --list-all
ss -lnt
```

Expect the host to wait for a verified release. Recheck admin SSH in a second window. Keep PostgreSQL private and the CRM service bound to loopback. Nginx may return 502 until the first application release.

### 6. Pair Jenkins with production

On Jenkins paste the full production host line from step 4. Stop if the fingerprint differs from the production console.

```bash
(
  set -eu
  umask 077
  test ! -e /etc/layacrm/known_hosts
  read -rp 'Verified production IP and host public key: ' hostkey
  printf '%s\n' "$hostkey" > /etc/layacrm/known_hosts
  ssh-keygen -lf /etc/layacrm/known_hosts
)
```

Reconfiguration restarts Jenkins. Wait for idle jobs, then verify the restricted SSH command reports a successful preflight.

```bash
cd /root/layacrm-installer
bash setup.sh --action configure-jenkins --server jenkins
ssh -T -i /etc/layacrm/deploy -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/etc/layacrm/known_hosts layadeploy@192.9.60.60 preflight
```

### 7. Approve the first release and automatic updates

**Stop here until staging tests, recovery rehearsal and ongoing deployment have explicit approval.** Verify the intended GitHub SHA and clear any stale queued builds. This production command enables the first release and future verified releases while the marker exists.

```bash
install -m600 /dev/null /etc/layacrm/allow-deploy
```

In Jenkins select **Laya-CRM → Build Now → Console Output**. Check tests, security scans, image transfer, deployment and HTTPS checks. The job polls GitHub roughly every two minutes for subsequent changes. Updates can cause downtime. Installer and Compose changes require separate review.

### 8. Verify the release and backups

Run on production after the first successful build.

```bash
cd /root/layacrm-installer
bash setup.sh --action status
bash setup.sh --action healthcheck
cat /opt/layacrm/runtime/current
git ls-remote https://github.com/ajithayal/layacrm.git refs/heads/main
curl -fsS https://lyacrm.com/api/v1/entry | jq -e '(.bootstrap|type)=="boolean"'
bash setup.sh --action backup
cat /opt/layacrm/runtime/last-backup
systemctl list-timers layacrm-backup.timer
```

Compare the deployed SHA with Jenkins and the approved GitHub revision. Open [Laya CRM](https://lyacrm.com) from an authorized client. For a fresh database, use the single-use key in `/opt/layacrm/uploads/platform-bootstrap.key` privately for platform setup. Confirm polling with a second approved release. Maintain encrypted off-host backups and test restoration on an isolated host.

To pause future deployments, disable the Jenkins job, wait for running work to finish and run `mv /etc/layacrm/allow-deploy "/etc/layacrm/paused-$(date +%s)"` on production. For failures, inspect `/var/log/layacrm/` privately and follow [troubleshooting](docs/TROUBLESHOOTING.md) and [rollback guidance](docs/DEPLOYMENT.md). Never delete data volumes to retry installation.

### Expected output

These are examples from the installer scripts. Values in angle brackets vary by build. A successful command on one host does not verify the other host.

```text
Preflight passed
Host prepared. Awaiting first verified Jenkins transfer. CRM is not deployed.
```

After the first release, look for these lines from the status, health and backup commands.

```text
Database connected
Current release: <40-character Git commit>
TLS, frontend, API and PostgreSQL verified
Verified backup <UTC timestamp>
```

## Output files

Default locations with `BASE=/opt/layacrm`. Treat backups, credentials, logs and uploaded documents as private. Never attach them to a public issue.

| Host | File or directory | Purpose |
| --- | --- | --- |
| Both | `/root/layacrm-installer/` | Reviewed installer checkout |
| Both | `/etc/layacrm/server.env` | Root-owned installer settings |
| Jenkins | `/var/lib/jenkins/layacrm.yaml` | Generated Jenkins configuration and job |
| Jenkins | `/etc/layacrm/deploy.pub` | Public deployment key to pair with production |
| Jenkins | `/etc/layacrm/known_hosts` | Verified production SSH identity |
| Production | `/etc/nginx/conf.d/layacrm.conf` | HTTPS reverse proxy configuration |
| Production | `/opt/layacrm/data/` | Persistent PostgreSQL storage |
| Production | `/opt/layacrm/uploads/` | Application files and first-run bootstrap material |
| Production | `/opt/layacrm/releases/<commit>.id` | Verified Docker image identifier |
| Production | `/opt/layacrm/runtime/current` | Active commit, distinct from the last transferred image |
| Production | `/opt/layacrm/runtime/history` | Release history |
| Production | `/opt/layacrm/runtime/last-backup` | Last verified backup timestamp |
| Production | `/opt/layacrm/backups/<timestamp>/` | Database, files, settings and checksums |
| Windows | `dist/` | Built frontend from `npm.cmd run build` |

### Check the latest backup

On production, verify the checksums without extracting files or modifying the database.

```bash
(
  set -eu
  stamp=$(cat /opt/layacrm/runtime/last-backup)
  [[ "$stamp" =~ ^[0-9]{8}T[0-9]{15}Z$ ]]
  cd "/opt/layacrm/backups/$stamp"
  sha256sum -c SHA256SUMS
)
```

```text
laya.dump: OK
files.tar.gz: OK
server.tar.gz: OK
release: OK
```

The daily timer runs at **02:15 server time**. Checksums confirm file integrity. Verify recoverability with a separate [restore rehearsal](docs/BACKUP-RESTORE.md).

## Troubleshooting

| Symptom | First check | Next action |
| --- | --- | --- |
| SSH login fails | Compare the host fingerprint against the console. | Check the admin source address, public key and file permissions. Stop on a mismatch. |
| Preflight stops | Read `/var/log/layacrm/install.log` on the affected host. | Verify the assigned IP, DNS, free ports, RAM and disk. |
| Builder offline | Run `journalctl -u jenkins -u layabuild -n 50 --no-pager` on Jenkins. | Check Java, plugin startup and the local agent connection. |
| Build passes but deployment stops | Inspect the Jenkins stage and production `/var/log/layacrm/deploy.log`. | Check the approved SHA, host pin and release authorization. |
| HTTPS returns 502 | Run `nginx -t` and `docker ps` on production. | Before first release, finish step 7. After release, rerun the health check. |
| Backup missing | Inspect `/var/log/layacrm/backup.log` and `systemctl list-timers layacrm-backup.timer`. | Check disk space and the last successful timestamp before retrying. |

[Full troubleshooting guide](docs/TROUBLESHOOTING.md) · [Deployment and rollback](docs/DEPLOYMENT.md) · [Back to installation](#installation-checklist)

## Windows development

For a fresh checkout, install Python 3.11+ and Node 22+, then run the following before startup.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd ci
npm.cmd run build
```

The startup script starts PostgreSQL in Docker and runs FastAPI on the host. Keep .env private and retain it with the Docker volume. To stop a foreground run use Ctrl+C and then docker compose stop. Rebuild after changing the frontend. Run API tests with `.\.venv\Scripts\python.exe -m unittest backend.test_crm` in a fresh process.

Run locally from D:/LayaCRM with Docker Desktop running. Use `./start.ps1` and open [LAYA CRM](http://localhost). To use the TLS development server run `./start.ps1 -Https` and open the local HTTPS origin on port 8443. The default PostgreSQL host port is 15432.

The default HTTP launcher listens on loopback port 80. This laptop opens [Laya Tech Pvt Ltd](http://localhost/org/layatech/login) with the existing `layatech` tenant selected. A single configured workspace is read-only on the sign-in and password reset forms. A different installation can set CRM_SIGNIN_WORKSPACE and CRM_SIGNIN_WORKSPACE_LABEL before launching. Use `./start.ps1 -Port 8010` to run manually on the former port instead.

For this Windows account, the Startup shortcut named Laya CRM runs `start.ps1 -AtSignIn` at sign-in. It waits for Docker Desktop and starts only the existing local database container. If another program owns port 80, the launcher leaves it alone and records the problem in `.local/localhost-start.log`. The standard loopback launcher redirects older port 8010 bookmarks when that port is free. To disable automatic launch, remove only the Laya CRM shortcut from the current user's Startup folder. The database and manual launcher are unaffected.

### Workspace setup

For a new multi-tenant deployment, use Platform administrator login and First-time setup. The platform administrator provisions licensed organizations. Each company administrator activates their account before creating employee accounts and the first managing director. Existing installations keep their credentials.

To request an invitation, choose **Create new organization**, enter the organization name and select **Send code**. Only the central Gmail mailbox receives the code. To use an existing invitation, enter the same organization name and choose **I already have a code**. The code expires after 24 hours. Automatic delivery requires the platform administrator to configure **Email Manager** over trusted HTTPS.

* [Current acceptance report and remaining work](docs/enterprise-acceptance.md)
* [Setup, architecture, backup, recovery and verification](docs/enterprise-operations.md)
* [Test accounts and permissions](docs/role-matrix.md)
* [API schema](docs/api-v1.json)

The MD can add employees and review the latest 100 audit events. MD and CEO have company scope, Management has branch scope, Manager has department scope within a branch, Team Leader has team scope and Team Member sees their own work. Leave records have additional privacy checks. Use consistent branch and team names.

See [the implementation report](docs/IMPLEMENTATION.md) for organization management, commercial handoffs, review policies, current limitations and test instructions. See [the SRS matrix](docs/traceability.csv) for outstanding requirements.


### Local account configuration

Configure CRM_MAIL_SENDER in the server environment before enabling Gmail delivery. Store the app password using the platform email settings. For a local installation, the server also reads the sender from the ignored .local/crm-identities.json file. The guarded live reset utility requires this file with the expected account identities. Example with placeholder addresses only:

    {"sender":"mail@example.org","owners":["admin@example.org","md@example.org"],"platform":"platform@example.org"}

Keep live credentials, databases and local identity files outside version control.

## Reference

[Server installation](docs/INSTALLATION.md) · [Jenkins automation](docs/JENKINS.md) · [Deployment](docs/DEPLOYMENT.md) · [Server validation](docs/SERVER-VALIDATION.md) · [Backup and recovery](docs/BACKUP-RESTORE.md)

[Back to top](#laya-crm)
