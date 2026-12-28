#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Report measured resource usage, services, TLS, endpoints and release history.
source "$(dirname "$0")/common.sh"
echo '========== LAYA CRM SERVER STATUS =========='
cat /etc/redhat-release
ip -br addr
LC_ALL=C vmstat 1 2 | awk 'END{print "CPU usage:",100-$15"%"}'
free -m; df -h /opt
for svc in docker nginx jenkins; do systemctl is-active "$svc" >/dev/null && echo "$svc active" || echo "$svc inactive or missing"; done
if [[ $ROLE == production ]]; then
 echo "URL https://$DOMAIN"
 if openssl s_client -connect 127.0.0.1:443 -servername "$DOMAIN" -verify_hostname "$DOMAIN" -verify_return_error </dev/null 2>/dev/null | openssl x509 -noout -enddate -checkend 0; then echo 'TLS valid'; else echo 'TLS invalid or unavailable'; fi
 for path in / /api/v1/entry; do
   curl --noproxy '*' --resolve "$DOMAIN:443:127.0.0.1" -fsS --max-time 6 -o /dev/null -w "$path HTTP %{http_code} TLS verify %{ssl_verify_result}\n" "https://$DOMAIN$path" || echo 'Request failed'
 done
 if db -Atc 'select 1' | grep -qx 1; then echo 'Database connected'; else echo 'Database failed'; fi
 echo "Current release: $(current)"
 tail -1 "$RUN/history" || echo 'No deployments recorded'
 cat "$RUN/last-backup" || echo 'No verified backup recorded'
 dc ps
fi
