#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Install signed RPM packages, plugin manager and isolated build identity.
source "$(dirname "$0")/common.sh"
sub preflight
dnf -y install git /usr/bin/curl wget java-21-openjdk-headless fontconfig rsync jq openssh-clients openssl gnupg2 unzip tar gzip firewalld policycoreutils-python-utils
sub configure-firewall
sub install-docker
key https://pkg.jenkins.io/rpm-stable/repodata/repomd.xml.key jenkins 5E386EADB55F01504CAE8BCF7198F4B714ABFC68
key https://aquasecurity.github.io/trivy-repo/rpm/public.key trivy 825AD9036F7C850E6A6FED4935B8ACA44FD9CA9F
cat >/etc/yum.repos.d/layacrm-ci.repo <<'EOF'
[layacrm-jenkins]
name=Jenkins LTS
baseurl=https://pkg.jenkins.io/rpm-stable
gpgkey=file:///etc/layacrm/jenkins.asc
gpgcheck=1
repo_gpgcheck=1
enabled=1
[layacrm-trivy]
name=Trivy
baseurl=https://aquasecurity.github.io/trivy-repo/rpm/releases/$basearch/
gpgkey=file:///etc/layacrm/trivy.asc
gpgcheck=1
enabled=1
EOF
if rpm -q jenkins >/dev/null && [[ ! -e $ETC/managed-ci ]]; then die 'Existing Jenkins installation requires manual review'; fi
touch "$ETC/managed-ci"
dnf -y install jenkins trivy
fetch https://github.com/gitleaks/gitleaks/releases/download/v8.28.0/gitleaks_8.28.0_linux_x64.tar.gz "$ETC/leaks.tar.gz"
echo "a65b5253807a68ac0cafa4414031fd740aeb55f54fb7e55f386acb52e6a840eb  $ETC/leaks.tar.gz" | sha256sum -c -
tar -xzf "$ETC/leaks.tar.gz" -C /usr/local/bin gitleaks
chmod 755 /usr/local/bin/gitleaks
fetch https://github.com/jenkinsci/plugin-installation-manager-tool/releases/download/2.17.0/jenkins-plugin-manager-2.17.0.jar "$ETC/plugins.jar"
echo "791f4b82363b6ee5686c180cb203237b4452d25154102caa3c960d662714f497  $ETC/plugins.jar" | sha256sum -c -
install -d -o jenkins -g jenkins /var/lib/jenkins/plugins
java -jar "$ETC/plugins.jar" --war /usr/share/java/jenkins.war --plugin-download-directory /var/lib/jenkins/plugins --plugins timestamper workflow-aggregator git github github-branch-source credentials-binding ssh-agent ws-cleanup configuration-as-code job-dsl
chown -R jenkins:jenkins /var/lib/jenkins/plugins
if ! id layabuild >/dev/null 2>&1; then useradd -m layabuild; touch "$ETC/managed-agent"; fi
[[ -f $ETC/managed-agent ]] || die 'Unmanaged build account'
usermod -aG docker layabuild
if id -nG jenkins | grep -qw docker; then die 'Controller must not have Docker access'; fi
if [[ ! -e $ETC/deploy ]]; then ssh-keygen -q -t ed25519 -N '' -f "$ETC/deploy"; fi
log "Provision $ETC/deploy.pub on production. Pin production host key in $ETC/known_hosts"
sub configure-jenkins
