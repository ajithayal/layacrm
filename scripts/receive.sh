#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Accept only preflight, image transfer, deployment and health commands from the restricted key.
source "$(dirname "$0")/common.sh"
case $REQUEST in
 preflight|healthcheck) sub "$REQUEST";;
 *)
 [[ $REQUEST =~ ^(transfer|deploy|pull)\ ([a-f0-9]{40})\ ([a-f0-9]{64})$ ]] || die 'Invalid command'
 operation=${BASH_REMATCH[1]}; sha=${BASH_REMATCH[2]}; digest=${BASH_REMATCH[3]}
 if [[ $operation == deploy ]]; then
   [[ $(cat "$REL/$sha.id") == "sha256:$digest" ]] || die 'Unverified image'
   sub deploy --version "$sha"
   exit
 fi
 lock
 tag=$APP:$sha
 if [[ -e $REL/$sha.id && $operation == transfer && $(cat "$REL/$sha.id") != "sha256:$digest" ]]; then die "Refusing changed image"; fi
 if [[ $operation == transfer && $REGISTRY == ssh ]]; then
   archive=$(mktemp "$RUN/transfer.XXXXXX")
   trap 'unlink "$archive"' EXIT
   cat > "$archive"
   tar -xOzf "$archive" manifest.json | jq -e --arg tag "$tag" 'length == 1 and .[0].RepoTags == [$tag]' >/dev/null
   docker load -i "$archive"
 elif [[ $operation == pull && $REGISTRY == ghcr ]]; then
   docker pull "$GHCR_IMAGE@sha256:$digest"
   if [[ -e $REL/$sha.id && $(docker image inspect -f '{{.Id}}' "$GHCR_IMAGE@sha256:$digest") != "$(cat "$REL/$sha.id")" ]]; then die 'Changed GHCR image'; fi
   docker tag "$GHCR_IMAGE@sha256:$digest" "$tag"
 else die 'Unapproved registry'; fi
 id=$(docker image inspect -f '{{.Id}}' "$tag")
 [[ $operation == pull || $id == "sha256:$digest" ]] || die 'Image ID mismatch'
 [[ ! -e $REL/$sha.id || $(cat "$REL/$sha.id") == "$id" ]] || die 'Immutable tag already exists'
 echo "$id" > "$REL/$sha.id"
 echo "$sha" > "$RUN/approved"
 ;;
esac
