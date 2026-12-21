param(
  [switch]$Https,
  [switch]$Lan,
  [switch]$AtSignIn,
  [ValidateRange(1,65535)][int]$Port = 80
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Test-LayaPortInUse([int]$Number) {
  return [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $Number
}
function Test-LayaDockerReady {
  try {
    & docker.exe info --format '{{.ServerVersion}}' 2>$null | Out-Null
    return $LASTEXITCODE -eq 0
  } catch { return $false }
}
function Write-LayaStartupLog([string]$Message) {
  if ($AtSignIn) {
    Add-Content -LiteralPath "$PSScriptRoot\.local\localhost-start.log" -Value "$(Get-Date -Format s)  $Message"
  }
}

if (!$env:CRM_DB_PORT) { $env:CRM_DB_PORT='15432' }
if ($AtSignIn) {
  if ($Https -or $Lan) { throw 'Automatic startup is local HTTP only.' }
  if (!(Test-Path -LiteralPath .local)) { New-Item -ItemType Directory -Path .local | Out-Null }
  if (Test-LayaPortInUse $Port) {
    Write-LayaStartupLog "Port $Port already has a listener. No changes made."
    exit 0
  }
  if (!(Test-Path -LiteralPath .env) -or !(Test-Path -LiteralPath dist/index.html)) {
    Write-LayaStartupLog 'Missing local configuration or UI build. Run setup manually.'
    exit 1
  }
  # At sign-in Docker Desktop may still be starting. Do not create or replace a database.
  Write-LayaStartupLog 'Waiting for Docker Desktop.'
  if (!(Test-LayaDockerReady)) {
    & docker.exe desktop start --detach | Out-Null
  }
  $ready = $false
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    if (Test-LayaDockerReady) {
      $state = & docker.exe compose ps --format '{{.Health}}' database
      if ($state -eq 'healthy') { $ready = $true; break }
      if (!$state) { & docker.exe compose start database | Out-Null }
    }
    Start-Sleep -Seconds 5
  }
  if (!$ready) {
    Write-LayaStartupLog 'Database unavailable. Check Docker Desktop and the existing Laya CRM container.'
    exit 1
  }
} else {
  if (!(Test-Path .env)) {
    $secret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    Set-Content .env "POSTGRES_PASSWORD=$secret" -Encoding ascii
  }
  docker compose up -d --wait database
  if ($LASTEXITCODE) { throw "PostgreSQL startup failed" }
}
$dbPassword = (Get-Content .env | Where-Object { $_.StartsWith('POSTGRES_PASSWORD=') }).Substring(18)
$env:DATABASE_URL = "postgresql+pg8000://laya:${dbPassword}@127.0.0.1:$env:CRM_DB_PORT/laya"
$env:CRM_TENANCY = '1'
if (!$env:CRM_SIGNIN_WORKSPACE) {
  $env:CRM_SIGNIN_WORKSPACE='layatech'
}
if ($env:CRM_SIGNIN_WORKSPACE -eq 'layatech' -and !$env:CRM_SIGNIN_WORKSPACE_LABEL) {
  $env:CRM_SIGNIN_WORKSPACE_LABEL='Laya Tech Pvt Ltd'
}
$options = @('--host','127.0.0.1','--no-proxy-headers')
if ($Lan) {
  $route = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' |
    Where-Object NextHop -ne '0.0.0.0' | Sort-Object RouteMetric,InterfaceMetric | Select-Object -First 1
  if (!$route) { throw 'No active IPv4 default route was found.' }
  $profile = Get-NetConnectionProfile -InterfaceIndex $route.InterfaceIndex
  if ($profile.NetworkCategory -eq 'Public') { throw 'LAN mode requires a private or domain network.' }
  $address = Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 |
    Where-Object { $_.AddressState -eq 'Preferred' -and !$_.SkipAsSource } | Select-Object -First 1
  if (!$address) { throw 'No active IPv4 address was found on the selected network.' }
  $env:CRM_LAN_IP = $address.IPAddress
  $env:CRM_LAN_SUBNET = "$($address.IPAddress)/$($address.PrefixLength)"
  $env:SECURE_COOKIE = '1'
  $env:CRM_PUBLIC_URL = "https://$($address.IPAddress)"
  if (Get-NetTCPConnection -LocalPort 80,443 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 80 or 443 already has a listener.'
  }
  & .\.venv\Scripts\python.exe -m tools.local_https $address.IPAddress
  if ($LASTEXITCODE) { throw 'Could not prepare the LAN TLS certificate.' }
  $redirect = Start-Process -FilePath (Resolve-Path '.\.venv\Scripts\python.exe').Path -ArgumentList @(
    '-m','uvicorn','tools.lan_redirect:app','--host','0.0.0.0','--port','80','--no-proxy-headers'
  ) -WindowStyle Hidden -PassThru
  try {
    & .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 0.0.0.0 --port 443 --no-proxy-headers --ssl-keyfile .local/lan/localhost.key --ssl-certfile .local/lan/localhost.crt
  } finally {
    if (!$redirect.HasExited) { Stop-Process -Id $redirect.Id }
  }
  exit $LASTEXITCODE
} elseif ($Https) {
  & .\.venv\Scripts\python.exe -m tools.local_https
  if ($LASTEXITCODE) { throw 'Local certificate generation failed' }
  $env:SECURE_COOKIE='1'
  $env:CRM_PUBLIC_URL='https://127.0.0.1:8443'
  $options += @('--port','8443','--ssl-keyfile','.local/localhost.key','--ssl-certfile','.local/localhost.crt')
} else {
  if (!$env:CRM_PUBLIC_URL) {
    $env:CRM_PUBLIC_URL = if ($Port -eq 80) { 'http://localhost' } else { "http://localhost:$Port" }
  }
  $options += @('--port', "$Port")
}
$legacyListener = $null
try {
  if (!$Https -and $Port -eq 80 -and !(Test-LayaPortInUse 8010)) {
    $legacyListener = Start-Process -FilePath (Resolve-Path '.\.venv\Scripts\python.exe').Path -ArgumentList @(
      '-m','uvicorn','tools.loopback_redirect:app','--host','127.0.0.1','--port','8010',
      '--no-proxy-headers','--no-access-log','--lifespan','off'
    ) -WindowStyle Hidden -PassThru
  }
  Write-LayaStartupLog "Starting Laya CRM on 127.0.0.1 port $Port."
  & .\.venv\Scripts\python.exe -m uvicorn backend.main:app @options
  $result = $LASTEXITCODE
  Write-LayaStartupLog "CRM exited with status $result."
} finally {
  if ($legacyListener -and !$legacyListener.HasExited) { Stop-Process -Id $legacyListener.Id }
}
exit $result
