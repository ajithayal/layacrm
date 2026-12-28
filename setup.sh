#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")"
actions=(exit install-production install-jenkins install-docker configure-nginx configure-database configure-firewall configure-ssl configure-jenkins deploy update backup restore rollback healthcheck status preflight configure-ssh)
case ${1:-} in
 --role) case ${2:-} in production|jenkins) action=install-$2;; *) exit 2;; esac; shift 2;;
 --action) action=${2:?Specify action}; shift 2;;
 --help|-h) echo 'bash setup.sh --role production|jenkins OR --action NAME [--config /etc/layacrm/server.env] [--dry-run]'; echo "${actions[*]}"; exit;;
 '') cat <<'MENU'
========================================
       LAYA CRM SERVER INSTALLER
========================================
 1. Complete Production Server Installation
 2. Complete Jenkins Server Installation
 3. Install Docker and Docker Compose
 4. Configure Nginx Reverse Proxy
 5. Configure Database
 6. Configure Firewall and SELinux
 7. Configure SSL Certificate
 8. Configure Jenkins CI/CD
 9. Deploy Laya CRM
10. Update Laya CRM
11. Backup Database and Files
12. Restore Backup
13. Rollback Application
14. Check Server Health
15. Check Service Status
16. Run Preflight Validation
17. Configure SSH
 0. Exit
========================================
MENU
 read -rp 'Enter your choice: ' n
 [[ $n =~ ^([0-9]|1[0-7])$ ]] || exit 2
 action=${actions[n]} ;;
 *) exit 2;;
esac
[[ $action == exit ]] && exit 0
for name in "${actions[@]}"; do
 if [[ $name == "$action" ]]; then exec bash "scripts/$name.sh" "$@"; fi
done
echo 'Unknown action' >&2
exit 2
