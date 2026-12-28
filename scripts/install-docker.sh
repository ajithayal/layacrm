#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Verify Docker repository key, install engine and Compose, check networking.
source "$(dirname "$0")/common.sh"
dnf -y install ca-certificates /usr/bin/curl openssl gnupg2 jq
if ! rpm -q docker-ce docker-compose-plugin >/dev/null; then
 if command -v docker >/dev/null && ! rpm -q docker-ce >/dev/null; then die 'Review existing non-CE Docker installation'; fi
 key https://download.docker.com/linux/centos/gpg docker 060A61C51B558A7F742B77AAC52FEB6B621E9F35
 cat >/etc/yum.repos.d/layacrm-docker.repo <<'EOF'
[layacrm-docker]
name=Docker CE stable
baseurl=https://download.docker.com/linux/centos/$releasever/$basearch/stable
gpgcheck=1
gpgkey=file:///etc/layacrm/docker.asc
enabled=1
EOF
 dnf -y install docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
mkdir -p /etc/docker
if [[ ! -e /etc/docker/daemon.json ]]; then
 echo '{"log-driver":"json-file","log-opts":{"max-size":"10m","max-file":"3"}}' >/etc/docker/daemon.json
fi
dockerd --validate --config-file=/etc/docker/daemon.json
systemctl enable --now docker
docker info >/dev/null
docker compose version
docker network inspect bridge >/dev/null
[[ $(docker version --format '{{.Server.Version}}' | cut -d. -f1) -ge 28 ]] || die 'Upgrade Docker to 28+ for loopback publishing'
