#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Provision PostgreSQL and persistent credentials only for a fresh database.
source "$(dirname "$0")/common.sh"
if ! grep -q pg8000 "$ROOT/backend/requirements.txt" || ! grep -q 'postgres:16' "$ROOT/compose.yaml"; then die 'Check database version'; fi
install -d -m700 "$SEC"
if [[ ! -s $SEC/db.env || ! -s $SEC/web.env ]]; then
 [[ ! -e $SEC/db.env && ! -e $SEC/web.env && ! -e $BASE/data/PG_VERSION && ! -e $RUN/current ]] || die 'Partial installation. Recover original credentials'
 printf 'POSTGRES_DB=laya\nPOSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" > "$SEC/db.env"
 cat >"$SEC/web.env" <<EOF
DATABASE_URL=postgresql+pg8000://laya:$(openssl rand -hex 32)@database:5432/laya
CRM_TENANCY=1
CRM_PUBLIC_URL=https://$DOMAIN
SECURE_COOKIE=1
FORWARDED_ALLOW_IPS=*
CRM_MAIL_SENDER=$SMTP_SENDER
EOF
fi
[[ ! -e $RUN/current || -e $BASE/data/PG_VERSION ]] || die 'Database storage missing'
protected "$SEC/web.env"; protected "$SEC/db.env"
dc up -d --wait database
pass=$(sed -n 's|^DATABASE_URL=postgresql+pg8000://laya:\([a-f0-9]*\)@database:5432/laya$|\1|p' "$SEC/web.env")
[[ $pass =~ ^[0-9a-f]{64}$ ]] || die 'Unexpected database configuration'
if [[ $(db -Atc "select count(*) from pg_roles where rolname='laya'") == 0 ]]; then
 [[ ! -e $RUN/current ]] || die 'Missing application role'
 db <<EOF
BEGIN;
CREATE ROLE laya LOGIN NOINHERIT PASSWORD '$pass';
CREATE ROLE laya_workspace_v1 NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
GRANT laya_workspace_v1 TO laya;
ALTER DATABASE laya OWNER TO laya;
COMMIT;
EOF
fi
db -Atc "select pg_has_role('laya','laya_workspace_v1','MEMBER')" | grep -qx t
log 'PostgreSQL ready. Application import applies migrations under the database owner.'
