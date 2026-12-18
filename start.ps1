param([switch]$Https, [switch]$Lan)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (!(Test-Path .env)) {
  $secret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
  Set-Content .env "POSTGRES_PASSWORD=$secret" -Encoding ascii
}
if (!$env:CRM_DB_PORT) { $env:CRM_DB_PORT='15432' }
docker compose up -d --wait database
if ($LASTEXITCODE) { throw "PostgreSQL startup failed" }
$dbPassword = (Get-Content .env | Where-Object { $_.StartsWith('POSTGRES_PASSWORD=') }).Substring(18)
$env:DATABASE_URL = "postgresql+pg8000://laya:${dbPassword}@127.0.0.1:$env:CRM_DB_PORT/laya"
$env:CRM_TENANCY = '1'
if (!$env:CRM_SIGNIN_WORKSPACE) {
  $env:CRM_SIGNIN_WORKSPACE='layatech'
  if (!$env:CRM_SIGNIN_WORKSPACE_LABEL) { $env:CRM_SIGNIN_WORKSPACE_LABEL='Laya Tech Pvt. Ltd.' }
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
  $options += @('--port','8010')
}
& .\.venv\Scripts\python.exe -m uvicorn backend.main:app @options
