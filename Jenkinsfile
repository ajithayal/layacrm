pipeline {
  agent { label 'laya-builder' }
  options {
    skipDefaultCheckout(true)
    disableConcurrentBuilds()
    timeout(time: 60, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '20'))
    timestamps()
  }
  environment {
    CI = 'true'
    DOCKER_CONFIG = "${WORKSPACE}@tmp/client"
  }
  stages {
    stage('Checkout main') {
      steps {
        cleanWs()
        script {
          def revision = checkout scm
          env.REVISION = revision.GIT_COMMIT
          env.IMAGE = "${env.LAYA_APP}:${env.REVISION}"
          // A verification-only revision still runs all build and security checks.
          env.VERIFY_ONLY = sh(script: 'git log -1 --format=%s', returnStdout: true).trim().startsWith('[verify-only]') ? 'true' : 'false'
        }
      }
    }
    stage('Source validation') {
      steps {
        sh '''set -eu
          test "$(git remote get-url origin)" = https://github.com/ajithayal/layacrm.git
          test "$(git rev-parse HEAD)" = "$REVISION"
          test "$(git rev-parse origin/main)" = "$REVISION"
          test ! -e .env
          test -s Dockerfile.production
          mkdir -p "$DOCKER_CONFIG"
        '''
      }
    }
    stage('Dependencies') {
      steps {
        sh '''docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/ci:Z" -w /ci node:22-alpine npm ci
          docker build -f config/Dockerfile.ci -t "laya-ci:$BUILD_NUMBER" .
        '''
      }
    }
    stage('Lint and type checks') {
      steps {
        sh '''set -e
          for file in setup.sh scripts/*.sh; do bash -n "$file"; done
          docker run --rm -v "$PWD:/mnt:Z" -w /mnt koalaman/shellcheck:v0.11.0 -x -P scripts setup.sh scripts/*.sh
          docker run --rm -v "$PWD:/ci:Z" -w /ci node:22-alpine node_modules/.bin/tsc --noEmit
        '''
      }
    }
    stage('Unit tests') {
      steps {
        sh '''docker run --rm -e HOME=/tmp -u "$(id -u):$(id -g)" -v "$PWD:/ci:Z" -w /ci node:22-alpine sh -ec 'node --test tools/*test.mjs'
          docker run --rm --network none "laya-ci:$BUILD_NUMBER" python -m unittest backend.test_crm
          docker run --rm --network none "laya-ci:$BUILD_NUMBER" python -m unittest backend.test_server_manager
        '''
      }
    }
    stage('PostgreSQL integration') {
      steps { sh 'bash scripts/ci-postgres.sh' }
    }
    stage('Gitleaks') {
      steps { sh 'gitleaks git --redact --no-banner . && git archive -o "$WORKSPACE@tmp/source.tar" HEAD && mkdir -p "$WORKSPACE@tmp/scan" && tar -xf "$WORKSPACE@tmp/source.tar" -C "$WORKSPACE@tmp/scan" && gitleaks dir -c .gitleaks.toml --redact --no-banner "$WORKSPACE@tmp/scan" ' }
    }
    stage('Build and tag release') {
      steps {
        sh '''docker build --pull -f Dockerfile.production --label "org.opencontainers.image.revision=$REVISION" --label org.opencontainers.image.source=https://github.com/ajithayal/layacrm -t "$IMAGE" .
          docker run --rm --network none "$IMAGE" python -c 'import backend.main'
        '''
      }
    }
    stage('Trivy') {
      steps { sh 'trivy image --image-src docker --exit-code 1 --severity HIGH,CRITICAL --scanners vuln "$IMAGE"' }
    }
    stage('Publish and verify') {
      when { expression { env.VERIFY_ONLY != 'true' } }
      steps {
        script {
          if (env.LAYA_REGISTRY == 'ghcr') {
            withCredentials([usernamePassword(credentialsId: 'laya-ghcr', usernameVariable: 'GH_USER', passwordVariable: 'GH_TOKEN')]) {
              sh '''set +x
                printf %s "$GH_TOKEN" | docker login ghcr.io -u "$GH_USER" --password-stdin
                docker tag "$IMAGE" "$LAYA_GHCR:$REVISION"
                docker push "$LAYA_GHCR:$REVISION"
                docker logout ghcr.io
              '''
            }
          }
        }
        sshagent(credentials: ['laya-deploy']) {
          sh 'bash scripts/ci-transfer.sh publish'
        }
      }
    }
    stage('Production preflight') {
      when { expression { env.VERIFY_ONLY != 'true' } }
      steps { sshagent(credentials: ['laya-deploy']) { sh 'bash scripts/ci-transfer.sh preflight' } }
    }
    stage('Backup, migrate, deploy and verify with compatible rollback') {
      when { expression { env.VERIFY_ONLY != 'true' } }
      steps { sshagent(credentials: ['laya-deploy']) { sh 'bash scripts/ci-transfer.sh deploy' } }
    }
    stage('HTTPS smoke test') {
      when { expression { env.VERIFY_ONLY != 'true' } }
      steps { sshagent(credentials: ['laya-deploy']) { sh 'bash scripts/ci-transfer.sh healthcheck' } }
    }
  }
  post {
    always {
      script {
        currentBuild.description = "${env.REVISION ?: 'checkout'} | ${currentBuild.currentResult}"
        echo "Laya CRM deployment ${currentBuild.description}"
      }
      cleanWs(deleteDirs: true, disableDeferredWipeout: true)
    }
  }
}
