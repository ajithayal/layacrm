#!/usr/bin/env bash
set -Eeuo pipefail
if [[ ${1:-} == --help ]]; then echo 'Run ephemeral Jenkins database integration'; exit; fi
[[ ${BUILD_NUMBER:-} =~ ^[0-9]+$ ]] || exit 2
name=laya-qa-$BUILD_NUMBER
POSTGRES_PASSWORD=$(openssl rand -hex 32)
export POSTGRES_PASSWORD
cid=$(docker run --rm -d --name "$name" --network none -e POSTGRES_USER=laya -e POSTGRES_PASSWORD postgres:16-alpine)
trap 'docker stop "$cid" >/dev/null' EXIT
for _ in {1..40}; do
 if docker exec "$cid" pg_isready -h 127.0.0.1 -U laya; then break; fi
 sleep 1
done
docker run --rm --network "container:$cid" -e POSTGRES_PASSWORD -e CRM_MAIL_SENDER=qa@example.invalid -e QA_PG_PORT=5432 "laya-ci:$BUILD_NUMBER" sh -ec '
 umask 077
 echo "POSTGRES_PASSWORD=$POSTGRES_PASSWORD" >.env
 python -m unittest backend.test_tenants
'
