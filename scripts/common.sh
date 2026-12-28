#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
TASK=$(basename "$0" .sh)
ETC=/etc/layacrm
CFG=$ETC/server.env
VERSION='' BACKUP='' DRY=no ROLE=production CONFIRM='' MODE=check REQUEST=''
log(){ printf '[%s] %s\n' "$(date -Is)" "$*" >&2; }
die(){ log "$*"; exit 1; }
trap 'log "Failed in $TASK at line $LINENO"; exit 1' ERR
# Public options and paths consumed by individual entry points.
export REQUEST BACKUP MODE CONFIRM SEC REL BK
while (($#)); do
 case $1 in
 --help|-h) echo "$TASK [--config /absolute/path] [--dry-run] [--server production|jenkins] [--environment production] [--version FULL_SHA] [--backup TIMESTAMP] [--confirm RESTORE-TIMESTAMP] [--mode check|apply]"; exit;;
 --dry-run) DRY=yes;;
 --config) CFG=$2; shift;;
 --request) REQUEST=$2; shift;;
 --version) VERSION=$2; shift;;
 --environment) [[ $2 == production ]] || die 'Only production supported'; shift;;
 --backup) BACKUP=$2; shift;;
 --server) ROLE=$2; shift;;
 --mode) MODE=$2; shift;;
 --confirm) CONFIRM=$2; shift;;
 *) die "Unknown argument";;
 esac
 shift
done
[[ $TASK == *jenkins ]] && ROLE=jenkins
[[ $ROLE == production || $ROLE == jenkins ]] || die 'Invalid server'
[[ -z $VERSION || $VERSION =~ ^[a-f0-9]{40}$ ]] || die 'Expected full commit SHA'
if [[ $DRY == yes ]]; then
 log "Plan only: $TASK ($ROLE), version ${VERSION:-configured release}. No system changes."
 sed -n '/^# Plan:/p' "$ROOT/scripts/$TASK.sh"
 exit
fi
(( EUID == 0 )) || die 'Run as root'
install -d -m 700 "$ETC" /var/log/layacrm
case $TASK in deploy|update|rollback|receive) channel=deploy;; backup|restore) channel=backup;; *) channel=install;; esac
exec > >(tee -a "/var/log/layacrm/$channel.log") 2>&1
log "Starting $TASK"
if [[ ! -f $CFG ]]; then
 [[ -t 0 && $CFG == "$ETC/server.env" ]] || die 'Supply a protected configuration file'
 tmp=$(mktemp "$ETC/input.XXXXXX")
 while IFS='=' read -r k v || [[ -n $k ]]; do
   case $k in
    PG_IMAGE|REMOTE_BACKUP|GPG_RECIPIENT|WEBHOOK|SWAP_MB|SMTP_SENDER|GHCR_IMAGE) answer='';;
    *) read -rp "$k [$v]: " answer </dev/tty;;
   esac
   printf '%s=%s\n' "$k" "${answer:-$v}" >> "$tmp"
 done < "$ROOT/config/server.env.example"
 mv "$tmp" "$CFG"
fi
protected(){
 [[ $1 == /* && -f $1 && ! -L $1 && $(stat -c %u "$1") == 0 && $(stat -c %a "$1") =~ ^[46]00$ ]] || die "Expected root-owned private file: $1"
}
protected "$CFG"
while IFS='=' read -r k v || [[ -n $k ]]; do
 [[ -z $k || $k == '#'* ]] && continue
 if [[ ! $k =~ ^[A-Z_]+$ ]] || ! grep -q "^$k=" "$ROOT/config/server.env.example"; then die 'Unknown configuration field'; fi
 [[ $v =~ ^[a-zA-Z0-9_./:@+-]*$ ]] || die "Invalid characters in $k"
 printf -v "$k" '%s' "$v"
done < "$CFG"
[[ $SSL_MODE =~ ^(auto|existing|internal|dns|http01)$ && $WEBHOOK =~ ^(yes|no)$ ]] || die 'Invalid TLS or webhook setting'
[[ $APP =~ ^[a-z][a-z0-9-]{1,30}$ && $BASE =~ ^/opt/[a-zA-Z0-9_-]+$ && $DEPLOY_USER =~ ^[a-z][a-z0-9_-]+$ && $DEPLOY_USER != root ]] || die 'Invalid names or path'
[[ $REPO == https://github.com/ajithayal/layacrm.git && $BRANCH == main && $ENGINE =~ ^(auto|postgresql)$ ]] || die 'Repository, branch or engine mismatch'
[[ $DOMAIN =~ ^[a-z0-9][a-z0-9.-]+\.[a-z]+$ && $REGISTRY =~ ^(ssh|ghcr)$ && $GHCR_IMAGE =~ ^ghcr.io/[a-z0-9_-]+/[a-z0-9_-]+$ && $PG_IMAGE =~ ^postgres:16-alpine@sha256:[a-f0-9]{64}$ ]] || die 'Check domain and images'
for n in "$JENKINS_PORT" "$APP_PORT"; do if [[ ! $n =~ ^[1-9][0-9]{3,4}$ ]] || ((n<1024 || n>=65536)); then die 'Invalid port'; fi; done
if ! [[ $RETENTION =~ ^[1-9][0-9]{0,3}$ && $POLL_MINUTES =~ ^[1-9][0-9]?$ && $SWAP_MB =~ ^(0|[1-9][0-9]{2,4})$ ]] || ((POLL_MINUTES>=60)); then die 'Invalid limits'; fi
python3 - "$PROD_IP" "$JENKINS_IP" "$ADMIN_CIDR" "$LAN_CIDR" <<'PY'
import ipaddress as ip,sys
a,b=map(ip.IPv4Address,sys.argv[1:3])
admin,lan=map(ip.IPv4Network,sys.argv[3:])
if a==b or min(admin.prefixlen,lan.prefixlen)<8 or any(x.is_loopback or x.is_multicast or x.is_unspecified for x in [a,b]): sys.exit("Invalid network")
PY
[[ $IP_AUTHORIZED == yes ]] || die 'Confirm IP allocation and network authorization first'
if [[ -f $ETC/server.env && $CFG != "$ETC/server.env" && -e $ETC/managed-production ]]; then
 for immutable in APP BASE DEPLOY_USER PG_IMAGE; do
   grep -qxF "$immutable=${!immutable}" "$ETC/server.env" || die 'Storage or database changes require a separate migration plan'
 done
fi
if [[ $CFG != "$ETC/server.env" ]]; then
 if [[ -f $ETC/server.env ]]; then install -m600 "$ETC/server.env" "$ETC/previous-$(date +%s%N)"; fi
 install -m 600 "$CFG" "$ETC/server.env"; fi
RUN=$BASE/runtime
SEC=$BASE/config
REL=$BASE/releases
BK=$BASE/backups
export APP BASE APP_PORT PG_IMAGE
sub(){ bash "$ROOT/scripts/$1.sh" --server "$ROLE" "${@:2}"; }
lock(){ exec 9>/run/layacrm.lock; flock -n 9 || die 'Another deployment or backup is active'; }
dc(){ LAYA_IMAGE="${IMAGE:-$APP:unreleased}" docker compose --env-file "$SEC/db.env" -p "$APP" -f "$ROOT/compose.production.yaml" "$@"; }
db(){ dc exec -T database psql -X -v ON_ERROR_STOP=1 -U postgres -d laya "$@"; }
save(){ if [[ -f $1 ]]; then install -D -m600 "$1" "$ETC/history/$(date +%s%N)-$(basename "$1")"; fi; }
fetch(){ curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 "$1" -o "$2"; }
key(){
 fetch "$1" "$ETC/$2.asc"
 [[ $(gpg --batch --show-keys --with-colons "$ETC/$2.asc" | awk -F: '$1=="fpr" && !f++ {print $10}') == "$3" ]] || die 'Unexpected signing key'
 rpm --import "$ETC/$2.asc"
}
current(){ cat "$RUN/current" 2>/dev/null || true; }
schema(){ dc exec -T database pg_dump -U postgres -d laya -s --no-owner --no-privileges | sed -E '/^\\(un)?restrict /d' | sha256sum | cut -d' ' -f1; }
