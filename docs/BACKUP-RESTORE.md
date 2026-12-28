# Backup and restore

Check systemctl list-timers layacrm-backup.timer. Daily backups run at 02:15 server time. Each root-only backup directory contains a native PostgreSQL custom dump, compressed uploads and configuration, server settings, a release identifier and SHA256SUMS. Files include sensitive keys. Restrict filesystem access and encrypt the storage. For an encrypted remote copy configure REMOTE_BACKUP=user@host:/directory and GPG_RECIPIENT as a trusted 40-hex fingerprint. Provision root's verified SSH known_hosts and GPG public key independently. Test decryption on another system. Retention applies locally only.

```bash
sudo bash setup.sh --action backup
sudo cat /opt/layacrm/runtime/last-backup
sudo bash setup.sh --action restore --backup "$STAMP" --mode check
```

Use the exact timestamp from last-backup as STAMP. Validation verifies checksums and archives, restores into a new isolated database and checks tenant and employee tables. Production remains selected. Compare expected counts, orphan checks, permissions and linked attachments on an isolated recovery host before approving a cutover. Scheduled dumps use PostgreSQL snapshots. For a fully synchronized file copy stop application writes during the backup.

Apply only after explicit approval, in a maintenance window with a current independent backup. Use the matching application release and configuration. Run sudo bash setup.sh --action restore --backup "$STAMP" --mode apply and enter the prompted RESTORE- timestamp confirmation. The script stops the app, makes another backup and renames the validated database into service. It preserves the previous database and uploads for manual recovery. It does not overwrite host secrets. If credentials differ, reconcile them offline before applying. Never start the mail worker on a recovery copy with outgoing delivery enabled.

After restore verify HTTPS, tenant and employee counts, orphan-free asset links and actual file access. On a failure keep web stopped, inspect retained before_restore databases and restore directories, and obtain approval for any corrective switch. Archive or remove retained recovery copies only after separate authorization.
