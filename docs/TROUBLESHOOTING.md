# Troubleshooting

* Run sudo bash setup.sh --action status and inspect /var/log/layacrm/install.log, deploy.log and backup.log. Do not share raw logs or environment files. Use journalctl -u nginx, -u docker, -u jenkins or -u layabuild as appropriate.
* A preflight failure means check the address, DNS, disk space, SELinux, active firewalld zones, RAM or an occupied port. Do not change network settings or stop unrelated services to bypass validation.
* For 502 before the first build, check the pairing, approval file, approved image and Jenkins result. For 403 verify that Nginx supplies HTTPS forwarding headers. Do not publish 8010 or 5432. Verify from a second authorized machine that private ports cannot be reached.
* For TLS failures, validate the chain, domain, host time and trust store. Run nginx -t before reload. For Certbot check certbot renew --dry-run only with approval for validation traffic.
* A failed signing fingerprint, checksum, host key or Trivy gate requires independent review. Do not disable the verification. Update dependencies and rebuild from a reviewed revision.
* A rejected revision can mean main advanced during the build. Run a fresh main job. Never force-push or retag an existing release. If a new build produces different bytes for a previously transferred SHA, investigate build inputs and use a fresh reviewed revision.
* For migration failure inspect the recorded schema and health. A failed initial release has no previous image. Keep PostgreSQL and uploads intact. Follow [Backup and restore](BACKUP-RESTORE.md) for a supervised recovery. Never reset a volume.
* SSH failures require checking authorized CIDRs, the from restriction, pinned Ed25519 host key, sudoers validation, SELinux denials and the forced command. Keep a recovery console available.
