#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Check OS, capacity, address, DNS and listening ports.
source "$(dirname "$0")/common.sh"
if ! grep -qxE 'ID="?almalinux"?' /etc/os-release || ! grep -qE '^VERSION_ID="?9([."]|$)' /etc/os-release; then die 'Requires AlmaLinux 9'; fi
[[ $(uname -m) == x86_64 ]] || die 'x86_64 required'
host=$PROD_IP; ports="80 443 $APP_PORT"; min=1850
if [[ $ROLE == jenkins ]]; then host=$JENKINS_IP; ports=$JENKINS_PORT; min=3800; fi
ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1 | grep -Fx "$host" || die 'Approved address is not configured locally'
ram=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
log "CPU $(nproc), RAM $ram MiB"; df -h /opt; ss -lnt
((ram>=min && $(nproc)>=2)) || die 'Insufficient RAM or CPU'
for path in /opt /var; do (( $(df -Pm "$path" | awk 'END{print $4}') >= 10240 )) || die 'Need 10 GiB free'; done
for site in github.com download.docker.com registry-1.docker.io; do getent hosts "$site" >/dev/null || die "DNS failed: $site"; done
curl -fsSI --connect-timeout 10 https://github.com >/dev/null
for p in $ports; do
 if [[ -n $(ss -H -lnt "sport = :$p") ]]; then
   if [[ $ROLE == production && $p == "$APP_PORT" ]] && [[ -f $SEC/web.env ]] && [[ $(dc port web 8010) == "127.0.0.1:$APP_PORT" ]]; then continue; fi
   if [[ $ROLE == production && $p != "$APP_PORT" && -f /etc/nginx/conf.d/layacrm.conf ]] && systemctl is-active --quiet nginx; then continue; fi
   if [[ $ROLE == jenkins && -f $ETC/jenkins.yaml ]] && systemctl is-active --quiet jenkins; then continue; fi
   die "Port $p already occupied; inspect before continuing"
 fi
done
[[ $(getenforce) == Enforcing ]] || die 'Enable SELinux enforcing first'
if [[ $ROLE == production ]]; then
 getent ahostsv4 "$DOMAIN" | awk '{print $1}' | grep -Fx "$host" >/dev/null || die 'Check internal DNS mapping'
 if [[ -n $(current) ]]; then
   (( $(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo) >= 320 )) || die 'Existing server under memory pressure. Stop rollout'
 elif [[ ! -f $BASE/data/PG_VERSION ]]; then
   (( $(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo) >= 1280 )) || die 'Insufficient available memory. Upgrade to 4 GiB or more'
 else
   (( $(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo) >= 960 )) || die 'Insufficient headroom for web service'
 fi
fi
log 'Preflight passed'
