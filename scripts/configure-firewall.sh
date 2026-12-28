#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Preserve SSH access, restrict managed ports and enable SELinux reverse proxy.
source "$(dirname "$0")/common.sh"
[[ $(getenforce) == Enforcing ]] || die 'SELinux must be enforcing'
if [[ -n ${SSH_CONNECTION:-} ]]; then
 python3 - "$ADMIN_CIDR" "${SSH_CONNECTION%% *}" <<'PY'
import ipaddress as ip,sys
if ip.ip_address(sys.argv[2]) not in ip.ip_network(sys.argv[1]): sys.exit("Current SSH client outside management range")
PY
fi
if [[ $ROLE == production && $SSL_MODE != http01 && -e $ETC/http01-enabled ]]; then
 die 'Review previously authorized HTTP validation rules before switching modes'
fi
systemctl enable --now firewalld
zone=$(firewall-cmd --get-default-zone)
mapfile -t zones < <(firewall-cmd --get-active-zones | awk '/^[^ ]/ && $1!="docker"{print $1}')
[[ ${#zones[@]} -le 1 && ${zones[0]:-$zone} == "$zone" ]] || die 'Review multiple firewall zones before applying rules'
rule(){
 for scope in runtime permanent; do
   local opts=(--zone="$zone")
   if [[ $scope == permanent ]]; then opts+=(--permanent); fi
   firewall-cmd "${opts[@]}" --add-rich-rule="$1"
 done
}
restrict(){
 local port=$1; shift
 for net in "$@"; do rule "rule family=ipv4 priority=-300 source address=$net port port=$port protocol=tcp accept"; done
 rule "rule priority=-290 port port=$port protocol=tcp reject"
}
if [[ $ROLE == production ]]; then
 restrict 22 "$ADMIN_CIDR" "$JENKINS_IP/32"
 restrict 443 "$LAN_CIDR" "$ADMIN_CIDR"
 if [[ $SSL_MODE == http01 ]]; then touch "$ETC/http01-enabled"; firewall-cmd --add-service=http; firewall-cmd --permanent --add-service=http; else restrict 80 "$LAN_CIDR" "$ADMIN_CIDR"; fi
 restrict 5432
 setsebool -P httpd_can_network_connect on
else
 restrict 22 "$ADMIN_CIDR"
 restrict "$JENKINS_PORT" "$ADMIN_CIDR"
fi
firewall-cmd --list-all
