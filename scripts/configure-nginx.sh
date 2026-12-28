#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Install and validate a dedicated TLS virtual host.
source "$(dirname "$0")/common.sh"
# Resolve the loopback host port from the same Compose model used by deployment.
[[ -s $SEC/web.env && -s $SEC/db.env ]] || die 'Configure database first'
upstream=$(dc config --format json | jq -er '.services.web.ports[] | select(.host_ip=="127.0.0.1" and .target==8010) | .published')
[[ $upstream == "$APP_PORT" ]] || die 'Unexpected web port'
file=/etc/nginx/conf.d/layacrm.conf
if [[ -f $file ]] && ! grep -q '^# Managed by Laya CRM' "$file"; then die 'Unmanaged site exists'; fi
if grep -Flr "server_name $DOMAIN;" /etc/nginx | grep -vxF "$file"; then die 'Duplicate domain'; fi
save "$file"
tmp=$(mktemp); if [[ -f $file ]]; then cp "$file" "$tmp"; fi
cat >"$file" <<EOF
# Managed by Laya CRM
server {
 listen 80;
 server_name $DOMAIN;
 location /.well-known/acme-challenge/ { root /var/www/layacrm; }
 location / { return 301 https://$DOMAIN\$request_uri; }
}
server {
 listen 443 ssl;
 server_name $DOMAIN;
 ssl_certificate /etc/pki/tls/layacrm/fullchain.pem;
 ssl_certificate_key /etc/pki/tls/layacrm/privkey.pem;
 ssl_protocols TLSv1.2 TLSv1.3;
 access_log /var/log/nginx/layacrm.access.log;
 error_log /var/log/nginx/layacrm.error.log;
 add_header X-Content-Type-Options nosniff always;
 add_header X-Frame-Options SAMEORIGIN always;
 add_header Referrer-Policy no-referrer always;
 client_max_body_size 64m;
 location / {
  proxy_pass http://127.0.0.1:$upstream;
  proxy_http_version 1.1;
  proxy_set_header Host $DOMAIN;
  proxy_set_header X-Forwarded-Proto https;
  proxy_set_header X-Forwarded-For \$remote_addr;
  proxy_read_timeout 120s;
  proxy_send_timeout 120s;
 }
}
EOF
restorecon "$file"
if ! nginx -t; then
 if [[ -s $tmp ]]; then cp "$tmp" "$file"; else mv "$file" "$ETC/failed-nginx"; fi
 die 'Nginx validation failed'
fi
systemctl enable --now nginx
systemctl reload nginx
