#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Install one source-restricted forced command. Existing administrator SSH keys stay intact.
source "$(dirname "$0")/common.sh"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
 useradd -m -s /bin/bash "$DEPLOY_USER"
 touch "$ETC/managed-$DEPLOY_USER"
fi
[[ -f $ETC/managed-$DEPLOY_USER ]] || die 'Refusing to reuse unmanaged user'
home=$(getent passwd "$DEPLOY_USER" | cut -d: -f6)
install -d -m700 -o "$DEPLOY_USER" "$home/.ssh"
ssh-keygen -lf "$ETC/deploy.pub"
[[ $(wc -l < "$ETC/deploy.pub") == 1 && $(cut -d' ' -f1 "$ETC/deploy.pub") == ssh-ed25519 ]] || die 'Expected one Ed25519 key'
save "$home/.ssh/authorized_keys"
printf 'from="%s",restrict,command="/usr/local/sbin/laya-gate" %s\n' "$JENKINS_IP" "$(cat "$ETC/deploy.pub")" > "$home/.ssh/authorized_keys"
chown "$DEPLOY_USER" "$home/.ssh/authorized_keys"
chmod 600 "$home/.ssh/authorized_keys"
cat >/usr/local/sbin/laya-gate <<'EOF'
#!/usr/bin/env bash
set -Eeuo pipefail
exec sudo -n /usr/local/sbin/laya-receive "$SSH_ORIGINAL_COMMAND"
EOF
# The receiver reads its argument at runtime.
# shellcheck disable=SC2016
printf '#!/usr/bin/env bash\nset -Eeuo pipefail\nexec bash %s/scripts/receive.sh --request "$1"\n' "$BASE" >/usr/local/sbin/laya-receive
chmod 755 /usr/local/sbin/laya-{gate,receive}
echo "$DEPLOY_USER ALL=(root) NOPASSWD: /usr/local/sbin/laya-receive" > "$ETC/sudoers"
visudo -cf "$ETC/sudoers"
install -m440 "$ETC/sudoers" /etc/sudoers.d/layacrm
restorecon -R "$home/.ssh" /usr/local/sbin/laya-{gate,receive} /etc/sudoers.d/layacrm
systemctl enable --now sshd
