#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Validate existing certificate or perform explicitly authorized ACME issuance.
source "$(dirname "$0")/common.sh"
cert=/etc/pki/tls/layacrm
install -d -m700 "$cert"
case $SSL_MODE in
 auto|existing|internal)
   if [[ $SSL_MODE == auto && -s /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]]; then
     ln -sfn "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" "$cert/fullchain.pem"
     ln -sfn "/etc/letsencrypt/live/$DOMAIN/privkey.pem" "$cert/privkey.pem"
   fi;;
 dns|http01)
   [[ -n $ACME_EMAIL ]] || die 'Set ACME_EMAIL'
   dnf -y install epel-release
   dnf -y install certbot
   if [[ $SSL_MODE == dns ]]; then
     protected "$ETC/cloudflare.ini"
     dnf -y install python3-certbot-dns-cloudflare
     args=(--dns-cloudflare --dns-cloudflare-credentials "$ETC/cloudflare.ini")
   else
     install -d -m755 /var/www/layacrm
     restorecon -R /var/www/layacrm
     args=(--webroot -w /var/www/layacrm)
     if ! systemctl is-active --quiet nginx; then
       [[ ! -e /etc/nginx/conf.d/layacrm.conf ]] || die 'Existing Nginx site needs manual ACME review'
       cat >/etc/nginx/conf.d/layacrm.conf <<EOF
# Managed by Laya CRM
server { listen 80; server_name $DOMAIN; location /.well-known/acme-challenge/ { root /var/www/layacrm; } location / { return 404; } }
EOF
       nginx -t
       systemctl start nginx
     fi
   fi
   certbot certonly --non-interactive --agree-tos -m "$ACME_EMAIL" -d "$DOMAIN" "${args[@]}" --keep-until-expiring
   ln -sfn "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" "$cert/fullchain.pem"
   ln -sfn "/etc/letsencrypt/live/$DOMAIN/privkey.pem" "$cert/privkey.pem"
   mkdir -p /etc/letsencrypt/renewal-hooks/deploy
   printf '#!/usr/bin/env bash\nset -Eeuo pipefail\nnginx -t && systemctl reload nginx\n' >/etc/letsencrypt/renewal-hooks/deploy/layacrm
   chmod 700 /etc/letsencrypt/renewal-hooks/deploy/layacrm
   systemctl enable --now certbot-renew.timer;;
 *) die 'Use auto, existing, internal, dns or http01';;
esac
[[ -s $cert/fullchain.pem && -s $cert/privkey.pem ]] || die "Supply trusted fullchain.pem and privkey.pem in $cert. No insecure fallback."
openssl x509 -in "$cert/fullchain.pem" -checkend 86400 -noout
openssl verify -verify_hostname "$DOMAIN" -untrusted "$cert/fullchain.pem" "$cert/fullchain.pem"
diff <(openssl pkey -in "$cert/privkey.pem" -pubout) <(openssl x509 -in "$cert/fullchain.pem" -pubkey -noout)
restorecon -R "$cert"
