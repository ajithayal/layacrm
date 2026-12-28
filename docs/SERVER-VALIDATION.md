# Local server automation validation

## Workstation evidence

* The production Dockerfile built the Vite frontend with TypeScript and served it from FastAPI. A separate CI image also built. The original CRM still responded on port 80 after the disposable services were stopped.
* Bash syntax, 17 installer action dry runs and ShellCheck 0.11 passed. Run shellcheck -x -P scripts setup.sh scripts/*.sh from the checkout. Dry runs describe actions and skip system changes.
* Docker Desktop accepted compose.production.yaml via docker compose config -q. The isolated test project used named QA volumes in place of SELinux host bind mounts, a loopback test port and random credentials. The database had no published host port. The web limit was 805306368 bytes.
* PostgreSQL 16 initialized the application and workspace roles. Startup migrations and a second backend import succeeded. Both backend.test_crm and backend.test_tenants passed. The tenant test used a synthetic sender and an ephemeral PostgreSQL instance with external networking disabled.
* A native custom-format dump restored into a second database. The restored control and employee tables were readable with zero tenants and employees as expected in the fresh fixture. This validates the native database path only.
* The first image scan found 72 high-severity matches. The revised Alpine runtime with updated cryptography reported zero HIGH or CRITICAL matches in Trivy 0.69.3. That scanner warned that its end-of-life list lacked Alpine 3.25. Re-scan every build with current vulnerability data.
* Local Nginx used the virtual host with a test hostname, upstream address and one-day test certificate. nginx -t and a certificate-verified HTTPS request to /api/v1/entry succeeded. The browser used a separate loopback QA listener and opened Sign in, Platform administrator and First-time setup. No real administrator was initialized.
* Gitleaks scanned a snapshot of the tracked and new non-ignored project files and the local Git history. Reviewed exceptions cover two synthetic credentials and one cookie argument expression. No other findings remained. A clean remote checkout of the proposed changes is pending publication approval.

## Required staging acceptance

1. Verify network allocation, DNS, both host addresses, approved admin network and SSH recovery. Test SELinux enforcing mode, DNF repositories, firewall reachability from permitted and denied clients, TLS issuance and renewal on AlmaLinux 9.
2. Validate Jenkins plugins, configuration, agent, credentials, polling, failed-build blocking and pinned SSH transfer. Verify controller isolation. Test optional GHCR and webhooks if selected.
3. Deploy twice in disposable staging. Confirm retained schema, users, permissions, document checksums, tenant counts and asset relationships. Verify scheduled backups, offsite decryption, retention, approved restore and compatible rollback. Test failed health checks and incompatible schema changes independently.
4. Load-test both hosts and measure memory and disk use. The 2 GB production host has not been certified.
5. Obtain separate production approval before activation. No live server, DNS, mail, SSH or database configuration was changed during workstation validation.
