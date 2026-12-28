#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Capture a native database dump, configuration and files, verify and rotate.
source "$(dirname "$0")/common.sh"
if [[ $MODE != nested || ! -e /proc/$$/fd/9 ]]; then lock; fi
stamp=$(date -u +%Y%m%dT%H%M%S%NZ)
dir=$BK/$stamp
mkdir -m700 "$dir"
dc exec -T database pg_dump -Fc -U postgres -d laya > "$dir/laya.dump"
dc exec -T database pg_restore -f /dev/null < "$dir/laya.dump"
tar -C "$BASE" -czf "$dir/files.tar.gz" uploads config
tar -C /etc -czf "$dir/server.tar.gz" layacrm
for f in files server; do tar -tzf "$dir/$f.tar.gz" >/dev/null; done
current > "$dir/release"
(cd "$dir" && sha256sum laya.dump files.tar.gz server.tar.gz release > SHA256SUMS && sha256sum -c SHA256SUMS)
if [[ -n $REMOTE_BACKUP ]]; then
 [[ $GPG_RECIPIENT =~ ^[A-Fa-f0-9]{40}$ && $REMOTE_BACKUP =~ ^[a-z0-9_]+@[a-zA-Z0-9.-]+:/[a-zA-Z0-9/_-]+$ ]] || die 'Invalid offsite settings'
 tar -C "$BK" -cf - "$stamp" | gpg --batch --encrypt --recipient "$GPG_RECIPIENT" > "$dir/archive.gpg"
 rsync -e 'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes' "$dir/archive.gpg" "$REMOTE_BACKUP/$stamp.gpg"
fi
echo "$stamp" > "$RUN/last-backup"
while IFS= read -r -d '' old; do
 [[ ${old##*/} =~ ^[0-9]{8}T[0-9]{15}Z$ && -f $old/SHA256SUMS ]] || continue
 find "$old" -maxdepth 1 -type f \( -name '*.tar.gz' -o -name laya.dump -o -name release -o -name SHA256SUMS -o -name archive.gpg \) -delete
 rmdir "$old"
done < <(find "$BK" -mindepth 1 -maxdepth 1 -type d -mtime "+$RETENTION" -print0)
log "Verified backup $stamp"
