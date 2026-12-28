#!/usr/bin/env bash
set -Eeuo pipefail
if [[ ${1:-} == --help ]]; then echo 'Jenkins: publish | preflight | deploy | healthcheck'; exit; fi
[[ $REVISION =~ ^[0-9a-f]{40}$ ]] || exit 2
remote(){ ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15 "$LAYA_HOST" "$@"; }
id=$(docker image inspect -f '{{.Id}}' "$IMAGE")
case $1 in
 publish)
   if [[ $LAYA_REGISTRY == ghcr ]]; then
     digest=$(docker image inspect -f '{{range .RepoDigests}}{{println .}}{{end}}' "$LAYA_GHCR:$REVISION" | grep -F "$LAYA_GHCR@sha256:" | cut -d: -f2)
     remote pull "$REVISION" "$digest"
   elif [[ $LAYA_REGISTRY == ssh ]]; then
     docker save "$IMAGE" | gzip -1 | remote transfer "$REVISION" "${id#sha256:}"
   else exit 2; fi;;
 deploy) remote deploy "$REVISION" "${id#sha256:}";;
 preflight|healthcheck) remote "$1";;
 *) exit 2;;
esac
