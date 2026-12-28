#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Prepare the production host, HTTPS, PostgreSQL, restricted delivery and backup timer. Activate an approved release if available.
source "$(dirname "$0")/common.sh"
sub preflight
if [[ -e $BASE && ! -f $ETC/managed-production ]]; then die "Review existing installation directory"; fi
touch "$ETC/managed-production"
dnf -y install git /usr/bin/curl wget rsync tar gzip unzip jq openssl nginx firewalld policycoreutils-python-utils openssh-server sudo gnupg2
install -d -m700 "$BASE" "$BASE"/{source,config,backups,logs,releases,scripts,runtime,backend}
if [[ ! -d $BASE/data ]]; then install -d -m700 "$BASE/data"; fi
if [[ ! -d $BASE/uploads ]]; then install -d -o 10001 -g 10001 -m700 "$BASE/uploads"; fi
[[ $(stat -c %u "$BASE/uploads") == 10001 ]] || die 'Review upload ownership before upgrading'
if [[ $ROOT != "$BASE" ]]; then
 if [[ -f $BASE/compose.production.yaml ]]; then
   tar -C "$BASE" -czf "$ETC/installer-$(date +%s%N).tar.gz" scripts compose.production.yaml compose.yaml backend/requirements.txt config/server.env.example
 fi
 install -m700 "$ROOT"/scripts/*.sh "$BASE/scripts/"
 install -m600 "$ROOT"/compose{,.production}.yaml "$BASE/"
 install -m600 "$ROOT/backend/requirements.txt" "$BASE/backend/"
 install -m600 "$ROOT/config/server.env.example" "$SEC/"
fi
if ((SWAP_MB>0)) && [[ ! -e $BASE/swap ]]; then
 dd if=/dev/zero of="$BASE/swap" bs=1M count="$SWAP_MB" status=none
 chmod 600 "$BASE/swap"; mkswap "$BASE/swap"; swapon "$BASE/swap"
 save /etc/fstab
 echo "$BASE/swap none swap sw 0 0" >> /etc/fstab
fi
save /etc/systemd/system/layacrm-backup.service
save /etc/systemd/system/layacrm-backup.timer
sub configure-ssh
sub configure-firewall
sub install-docker
sub configure-ssl
sub configure-database
sub configure-nginx
cat >/etc/systemd/system/layacrm-backup.service <<EOF
[Unit]
Description=Laya CRM verified backup
After=docker.service
[Service]
Type=oneshot
ExecStart=/bin/bash $BASE/scripts/backup.sh
EOF
cat >/etc/systemd/system/layacrm-backup.timer <<'EOF'
[Unit]
Description=Daily Laya CRM backup
[Timer]
OnCalendar=*-*-* 02:15:00
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now layacrm-backup.timer
if [[ -n $VERSION || -s $RUN/approved ]]; then
 sub deploy --version "${VERSION:-$(cat "$RUN/approved")}"
else
 log 'Host prepared. Awaiting first verified Jenkins transfer. CRM is not deployed.'
fi
