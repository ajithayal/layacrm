param([switch]$AcceptAndroidLicense)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$tag='laya-android-build:21'
docker image inspect $tag --format '{{.Id}}' 2>$null
if($LASTEXITCODE -ne 0){
  if(!$AcceptAndroidLicense){throw 'Read the Android SDK license before using -AcceptAndroidLicense.'}
  docker build --build-arg ACCEPT_ANDROID_SDK_LICENSE=yes -t $tag toolchain
  if($LASTEXITCODE){throw 'Android environment installation failed'}
}
if(!(Test-Path node_modules/@capacitor/android)){
  npm.cmd ci
  if($LASTEXITCODE){throw 'Dependency installation failed'}
  .\node_modules\.bin\cap.cmd sync android
  if($LASTEXITCODE){throw 'Platform sync failed'}
}
New-Item -ItemType Directory -Force -Path ../artifacts | Out-Null
docker run --rm --mount "type=bind,source=$PWD,target=/mobile" --mount type=volume,source=laya-gradle-cache,target=/root/.gradle $tag bash -c 'set -e; bash gradlew :app:assembleDebug --max-workers=2 --no-daemon --console=plain; apk=app/build/outputs/apk/debug/app-debug.apk; tools=/opt/android/build-tools/36.0.0; "$tools/apksigner" verify --verbose "$apk"; "$tools/aapt" dump badging "$apk" | grep -F "com.layatech.employee.EmployeeActivity"; "$tools/aapt" dump permissions "$apk"'
if($LASTEXITCODE){throw 'APK build or verification failed'}
Copy-Item -LiteralPath android/app/build/outputs/apk/debug/app-debug.apk -Destination ../artifacts/LAYA-Employee-debug.apk
Get-FileHash ../artifacts/LAYA-Employee-debug.apk
