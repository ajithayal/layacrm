#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Check previous immutable image and schema before switching, never restore data.
source "$(dirname "$0")/common.sh"
lock
old=$(cat "$RUN/previous")
[[ $old =~ ^[a-f0-9]{40}$ && $(schema) == "$(cat "$REL/$old.schema")" ]] || die 'No compatible previous release'
IMAGE=$APP:$old
[[ $(docker image inspect -f '{{.Id}}' "$IMAGE") == "$(cat "$REL/$old.id")" ]] || die 'Image mismatch'
active=$(current)
dc up -d --no-deps web
if ! sub healthcheck; then IMAGE=$APP:$active; dc up -d --no-deps web; sub healthcheck; die 'Rollback unsuccessful'; fi
echo "$active" > "$RUN/previous"
echo "$old" > "$RUN/current"
echo "$(date -Is) rollback $old" >> "$RUN/history"
