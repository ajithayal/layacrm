#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Validate main revision and image, back up, migrate, activate, smoke-test and roll back only on matching schema.
source "$(dirname "$0")/common.sh"
lock
sub preflight
VERSION=${VERSION:-$(cat "$RUN/approved")}
[[ $VERSION =~ ^[a-f0-9]{40}$ ]] || die 'No approved release'
repo=$BASE/source/layacrm
if [[ ! -d $repo/.git ]]; then git clone --no-checkout --single-branch --branch "$BRANCH" "$REPO" "$repo"; fi
[[ $(git -C "$repo" remote get-url origin) == "$REPO" ]] || die 'Wrong origin'
git -C "$repo" fetch --no-tags origin "$BRANCH"
[[ $(git -C "$repo" rev-parse FETCH_HEAD) == "$VERSION" ]] || die 'Stale or unapproved main revision'
IMAGE=$APP:$VERSION
[[ $(docker image inspect -f '{{.Id}}' "$IMAGE") == "$(cat "$REL/$VERSION.id")" && $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$IMAGE") == "$VERSION" ]] || die 'Image verification failed'
dc config -q
grep -Fxq "CRM_PUBLIC_URL=https://$DOMAIN" "$SEC/web.env"
grep -Fxq 'SECURE_COOKIE=1' "$SEC/web.env"
grep -Fxq 'CRM_TENANCY=1' "$SEC/web.env"
[[ -f $ETC/allow-deploy ]] || die 'Production owner approval required before activation'
old=$(current)
if [[ $old == "$VERSION" ]]; then sub healthcheck; exit; fi
if [[ -n $old ]]; then
 sub healthcheck
 schema > "$REL/$old.schema"
fi
if [[ -n $old ]]; then dc stop web; fi
recover(){
 trap - ERR
 if [[ -n $old ]] && [[ $(schema) == "$(cat "$REL/$old.schema")" ]]; then
   log "Attempting compatible rollback to $old"
   IMAGE=$APP:$old
   [[ $(docker image inspect -f '{{.Id}}' "$IMAGE") == "$(cat "$REL/$old.id")" ]] || die 'Previous image changed'
   dc up -d --no-deps web
   sub healthcheck
 else
   dc stop web || true
   log 'No compatible release. Manual review required. Database left intact.'
 fi
 exit 1
}
trap recover ERR
sub backup --mode nested
dc run --rm --no-deps web python -c 'import backend.main'
dc up -d --no-deps web
sub healthcheck
schema > "$REL/$VERSION.schema"
trap - ERR
echo "$old" > "$RUN/previous"
echo "$VERSION" > "$RUN/current.new"; mv "$RUN/current.new" "$RUN/current"
echo "$(date -Is) deploy $VERSION" >> "$RUN/history"
log "Deployed $VERSION"
