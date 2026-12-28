# Deploy and recover a release

Use [Installation](INSTALLATION.md) on two new hosts. Main is the only release branch. Production fetches the approved repository without checking out files for execution. Release images are built on Jenkins. The production receiver uses a source-restricted forced command and Docker image IDs. This authenticates the transfer to the configured Jenkins host. It is not independent third-party signing.

## Activation

After an authorized change window and successful staging checks, the production owner may enable deployments with the following command. This permits subsequent verified main builds until the file is removed.

```bash
sudo install -m600 /dev/null /etc/layacrm/allow-deploy
```

Start Build Now in the Jenkins Laya-CRM job. Until approval, the host can receive artifacts but activation stops. For an already transferred release use one of the following.

```bash
sudo bash setup.sh --action deploy --environment production
sudo bash scripts/update.sh --version "$APPROVED_FULL_SHA"
sudo bash setup.sh --action status
sudo bash setup.sh --action healthcheck
```

The receiver checks origin/main, release ID and image label. The deployment lock serializes changes. The installer runs one PostgreSQL instance with a separate non-superuser application owner and restricted tenant role. The first migration is the existing backend.main import. No localhost data is copied. Retrieve /opt/layacrm/uploads/platform-bootstrap.key privately on first boot. Open https://lyacrm.com, select platform first-time setup and create the administrator. The application consumes its single-use key. Verify tenant installation and configure mail separately.

Updates quiesce the application and capture a safety backup before migration. Expect downtime. Nginx, PostgreSQL and HTTPS /api/v1/entry must respond. Successful SHA and deployment times are under runtime. Application rollback is attempted only when the schema digest matches the previous release. Review data-only transformations before approving deployments since schema hashes cannot detect semantic incompatibility. On an incompatible migration stop and investigate, then apply a compatible forward fix. No automatic database restore.

```bash
sudo bash setup.sh --action rollback
```

Rollback requires a locally retained previous image, its recorded ID and the matching schema digest. Recheck health and audit records. Do not prune images or volumes automatically. Infrastructure script and Compose updates require separate operator review and a rerun of the installer. The pipeline replaces application images only.
