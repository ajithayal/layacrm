# AlmaLinux 9 installation

Use two clean x86_64 hosts with SELinux enforcing, a standard single firewalld zone, Python 3, Bash, curl, iproute, util-linux and a console for recovery. Run from a reviewed, root-owned checkout on each server, outside /opt/layacrm. Never run a pull request checkout as root. The Windows launcher is independent. See [Jenkins](JENKINS.md) before pairing.

## Network approval

192.9.60.60 is outside RFC 1918. Obtain written confirmation of the allocation and routing from the network owner or substitute the approved existing production address. The scripts never assign addresses, gateways or DNS. Map lyacrm.com to the production address in internal DNS. Confirm that both the authorized admin subnet and Jenkins can reach production SSH. Keep a console session open. The firewall script adds high-priority port restrictions and declines unexpected active zones. Run from the console if sudo strips SSH_CONNECTION. Inspect existing higher priority rules before enabling firewalld.

## Prepare both hosts

```bash
sudo install -d -m700 /etc/layacrm
sudo install -m600 config/server.env.example /etc/layacrm/server.env
sudoedit /etc/layacrm/server.env
bash setup.sh --help
```

Set JENKINS_IP, ADMIN_CIDR and LAN_CIDR as IPv4 values. Set IP_AUTHORIZED=yes only after approval. Supply SMTP_SENDER if enabling real mail later through CRM. The image uses PostgreSQL 16. Keep the pinned PG_IMAGE digest unless you have independently reviewed a database upgrade. An alternate root-owned 0600 file can be passed with --config /absolute/path and will be installed outside the checkout. No quoting, expansion or inline comments. Running interactively without the file prompts for the settings. A dry run describes the plan without validating the host.

## Install Jenkins first

```bash
sudo bash setup.sh --action preflight --server jenkins
sudo bash setup.sh --role jenkins
```

Transfer only /etc/layacrm/deploy.pub to the same path on production. Verify the production Ed25519 host public key via an independent console. Put the verified IP and public key in /etc/layacrm/known_hosts on Jenkins, then run sudo bash setup.sh --action configure-jenkins. An unpaired build cannot deploy.

## Prepare TLS on production

Default auto accepts an existing trusted fullchain.pem and privkey.pem in /etc/pki/tls/layacrm or an existing Certbot lineage. Use a root-owned 0600 private key. For internal PKI, install the approved CA under /etc/pki/ca-trust/source/anchors and run update-ca-trust on the host. Distribute trust to users. Internal and existing certificates need renewal through their issuer. With authorization for ACME terms, set ACME_EMAIL and SSL_MODE=dns for Certbot DNS-01 using a zone-scoped Cloudflare token in /etc/layacrm/cloudflare.ini (0600, dns_cloudflare_api_token). This explicitly authorizes temporary validation TXT records. SSL_MODE=http01 requires separately approved public DNS and HTTP reachability. Certbot uses a renewal timer. No Cloudflare Tunnel is enabled. No automatic public DNS changes in auto mode.

## Install production

```bash
sudo bash setup.sh --action preflight
sudo bash setup.sh --role production
```

The host waits for a verified release if one has not arrived. Follow [Deployment](DEPLOYMENT.md) for first activation. No build tools are installed on production. PostgreSQL stays on the Compose network. Nginx terminates TLS and forwards the same origin to FastAPI on loopback. Configure host resources and DNS before running the installer.

The 2 GB target is unproven. Limits are 512 MiB for PostgreSQL and 768 MiB for one web worker. Preflight checks physical memory, initial available RAM and 10 GiB free space. Also budget for images, database, restore copies and 30 days of backups. Measure representative load with docker stats and vmstat before approval. If memory pressure or OOM occurs, stop rollout and provision at least 4 GiB for further testing. SWAP_MB=0 is the default. Only set a positive size after approval. Use a dedicated Jenkins host with at least 4 GiB and preferably 8 GiB or more.
