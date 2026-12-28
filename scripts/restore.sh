#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Validate backup in an isolated database. Apply only with explicit confirmation and a safety backup.
source "$(dirname "$0")/common.sh"
lock
[[ $BACKUP =~ ^[0-9]{8}T[0-9]{15}Z$ && $MODE =~ ^(check|apply)$ ]] || die 'Specify --backup TIMESTAMP and --mode check or apply'
dir=$BK/$BACKUP
(cd "$dir" && sha256sum -c SHA256SUMS && tar -tzf files.tar.gz >/dev/null && tar -tzf server.tar.gz >/dev/null)
name=restore_$(date +%s%N)
dc exec -T database createdb -U postgres -O laya "$name"
dc exec -T database pg_restore --exit-on-error --single-transaction -U postgres -d "$name" < "$dir/laya.dump"
dc exec -T database psql -U postgres -d "$name" -v ON_ERROR_STOP=1 -c 'select count(*) from laya_control.tenants; select count(*) from laya_shared.employees;'
if [[ $MODE == check ]]; then
 dc exec -T database dropdb -U postgres "$name"
 log 'Restore validated'; exit
fi
[[ $(cat "$dir/release") == "$(current)" && -n $(current) ]] || die 'Use matching application release'
if [[ -z $CONFIRM && -t 0 ]]; then read -rp "Type RESTORE-$BACKUP to replace active data: " CONFIRM; fi
[[ $CONFIRM == "RESTORE-$BACKUP" ]] || die 'Restore not authorized'
stage=$(mktemp -d "$BASE/restore.XXXXXX")
tar -xzf "$dir/files.tar.gz" -C "$stage"
cmp -s "$stage/config/web.env" "$SEC/web.env" || die 'Credentials differ. Reconcile configuration before restore'
dc stop web
if ! sub backup --mode nested; then
 dc start web
 die 'Safety backup failed. Original application restarted'
fi
previous=before_$name
dc exec -T database psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<EOF
BEGIN;
ALTER DATABASE laya RENAME TO $previous;
ALTER DATABASE $name RENAME TO laya;
COMMIT;
EOF
mv "$BASE/uploads" "$stage/previous-uploads"
mv "$stage/uploads" "$BASE/uploads"
IMAGE=$APP:$(current)
dc up --no-deps --force-recreate -d web
sub healthcheck
log "Old database retained as $previous; previous files at $stage"
