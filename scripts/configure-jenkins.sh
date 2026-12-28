#!/usr/bin/env bash
set -Eeuo pipefail
# Plan: Configure JCasC, Job DSL, credentials, local WebSocket agent and main polling.
source "$(dirname "$0")/common.sh"
[[ -e $ETC/managed-ci ]] || die 'Run install-jenkins first'
home=/var/lib/jenkins
secret=$home/laya-secrets
save "$home/init.groovy.d/laya.groovy"
save /etc/systemd/system/jenkins.service.d/layacrm.conf
save /etc/systemd/system/layabuild.service
install -d -m700 -o jenkins -g jenkins "$secret" "$home/init.groovy.d"
install -d -m700 -o layabuild -g layabuild /home/layabuild/.ssh
if [[ ! -e $ETC/admin-password ]]; then openssl rand -hex 24 > "$ETC/admin-password"; fi
if [[ ! -e $ETC/github-token ]]; then touch "$ETC/github-token"; fi
for name in admin-password github-token deploy; do
 protected "$ETC/$name"
 install -o jenkins -g jenkins -m600 "$ETC/$name" "$secret/$name"
done
if [[ -e $ETC/known_hosts ]]; then
 ssh-keygen -F "$PROD_IP" -f "$ETC/known_hosts" >/dev/null || die 'No pinned production key'
 install -o layabuild -g layabuild -m600 "$ETC/known_hosts" /home/layabuild/.ssh/known_hosts
fi
credentials=''
if [[ -s $ETC/github-token ]]; then credentials="credentials('laya-github')"; fi
hook=''
if [[ $WEBHOOK == yes ]]; then hook='githubPush()'; fi
save "$home/layacrm.yaml"
cat >"$home/layacrm.yaml" <<EOF
jenkins:
  numExecutors: 0
  disableRememberMe: true
  slaveAgentPort: -1
  securityRealm:
    local:
      allowsSignup: false
      users:
        - id: "laya-admin"
          password: "\${admin-password}"
  authorizationStrategy:
    loggedInUsersCanDoAnything:
      allowAnonymousRead: false
  nodes:
    - permanent:
        name: "laya-builder"
        remoteFS: "/home/layabuild/work"
        numExecutors: 1
        mode: EXCLUSIVE
        launcher: "inbound"
  globalNodeProperties:
    - envVars:
        env:
          - {key: LAYA_HOST, value: "$DEPLOY_USER@$PROD_IP"}
          - {key: LAYA_APP, value: "$APP"}
          - {key: LAYA_REGISTRY, value: "$REGISTRY"}
          - {key: LAYA_GHCR, value: "$GHCR_IMAGE"}
credentials:
  system:
    domainCredentials:
      - credentials:
          - basicSSHUserPrivateKey:
              scope: GLOBAL
              id: "laya-deploy"
              username: "$DEPLOY_USER"
              privateKeySource:
                directEntry:
                  privateKey: "\${deploy}"
          - usernamePassword:
              scope: GLOBAL
              id: "laya-github"
              username: "ajithayal"
              password: "\${github-token}"
jobs:
  - script: |
      pipelineJob('Laya-CRM') {
        triggers { scm('H/$POLL_MINUTES * * * *'); $hook }
        definition {
          cpsScm {
            scm {
              git {
                remote { url('$REPO'); $credentials }
                branch('*/main')
              }
            }
            scriptPath('Jenkinsfile')
            lightweight(true)
          }
        }
      }
EOF
chown jenkins:jenkins "$home/layacrm.yaml"
install -m600 "$home/layacrm.yaml" "$ETC/jenkins.yaml"
cat >"$home/init.groovy.d/laya.groovy" <<'EOF'
import jenkins.model.Jenkins
def agent = Jenkins.get().getComputer('laya-builder')
if (agent != null) {
  new File('/var/lib/jenkins/laya-secrets/agent').text = agent.getJnlpMac()
}
EOF
chown jenkins:jenkins "$home/init.groovy.d/laya.groovy"
mkdir -p /etc/systemd/system/jenkins.service.d
cat >/etc/systemd/system/jenkins.service.d/layacrm.conf <<EOF
[Service]
Environment="JENKINS_PORT=$JENKINS_PORT"
Environment="JAVA_OPTS=-Djava.awt.headless=true -Djenkins.install.runSetupWizard=false -Xmx1024m"
Environment="CASC_JENKINS_CONFIG=$home/layacrm.yaml"
Environment="SECRETS=$secret"
UMask=0077
EOF
systemctl daemon-reload
systemctl enable jenkins
systemctl restart jenkins
url=http://127.0.0.1:$JENKINS_PORT
curl -fsS --retry 30 --retry-connrefused --retry-delay 2 "$url/jnlpJars/agent.jar" -o /home/layabuild/agent.jar
chown layabuild:layabuild /home/layabuild/agent.jar
[[ -s $secret/agent ]] || die 'Check Jenkins startup, JCasC and build node'
install -m600 -o layabuild -g layabuild "$secret/agent" /home/layabuild/agent.secret
cat >/etc/systemd/system/layabuild.service <<EOF
[Unit]
Description=Laya isolated Jenkins executor
After=jenkins.service docker.service
[Service]
User=layabuild
WorkingDirectory=/home/layabuild
ExecStart=/usr/bin/java -jar agent.jar -url $url/ -name laya-builder -secret @/home/layabuild/agent.secret -webSocket -workDir /home/layabuild
Restart=always
RestartSec=15
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable layabuild
systemctl restart layabuild
curl -fsS "$url/login" >/dev/null
log "Jenkins login responded. Admin laya-admin, password file $ETC/admin-password. Check node and host pin before first build."
