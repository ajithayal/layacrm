#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[[ $EUID == 0 ]] || { echo "Run from a reviewed checkout as root"; exit 1; }
docker compose version
install -d -m 700 /etc/laya-gateway
key=/etc/laya-gateway/key
if [[ ! -e "$key" ]]; then
  python3 -c 'import os,base64;open("/etc/laya-gateway/key","xb").write(base64.urlsafe_b64encode(os.urandom(32)))'
fi
[[ -f "$key" && ! -L "$key" ]]
chown 10001:10001 "$key"
chmod 400 "$key"
docker compose -p laya-gateway -f compose.gateway.yaml config -q
docker compose -p laya-gateway -f compose.gateway.yaml up -d --build
docker compose -p laya-gateway -f compose.gateway.yaml ps
