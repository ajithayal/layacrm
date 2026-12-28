#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Verify database, loopback binding, TLS, frontend and database-backed API.
source "$(dirname "$0")/common.sh"
[[ $(dc port web 8010) == "127.0.0.1:$APP_PORT" ]] || die 'Unexpected published address'
[[ $(docker inspect -f '{{len .HostConfig.PortBindings}}' "$(dc ps -q database)") == 0 ]] || die 'Database published'
db -Atc 'select 1' | grep -qx 1
for _ in {1..30}; do
 if curl -fsS --noproxy '*' --max-time 4 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/v1/entry" | jq -e '(.bootstrap|type)=="boolean"' >/dev/null &&
 curl -fsS --noproxy '*' --max-time 4 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/" | grep -qi 'id="root"'; then
   log 'TLS, frontend, API and PostgreSQL verified'; exit
 fi
 sleep 2
done
die 'Health check failed'
