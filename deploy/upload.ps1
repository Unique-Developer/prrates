# Puts Surat Mandi Rates on your Oracle Cloud server (or updates it). Run from the project folder:
#
#   First time (sets up the server, copies your database and .env):
#     powershell -ExecutionPolicy Bypass -File .\deploy\upload.ps1 -Server ubuntu@1.2.3.4 -Key $HOME\.ssh\oracle.key -Setup -Domain mandi.duckdns.org -WithData -WithEnv
#
#   Later updates (code only; the server keeps its own database and .env):
#     powershell -ExecutionPolicy Bypass -File .\deploy\upload.ps1 -Server ubuntu@1.2.3.4 -Key $HOME\.ssh\oracle.key
#
# -WithData replaces the server's database with a fresh backup of this PC's database (the server's old
# copy is kept next to it). Use it only for the first upload, or prices added on the website are replaced.

param(
  [Parameter(Mandatory = $true)] [string]$Server,
  [Parameter(Mandatory = $true)] [string]$Key,
  [switch]$Setup,
  [string]$Domain = '',
  [switch]$WithData,
  [switch]$WithEnv
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$sshOpts = @('-i', $Key, '-o', 'StrictHostKeyChecking=accept-new')

function Invoke-Native([string]$exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { throw "$exe failed (exit code $LASTEXITCODE)" }
}

if (-not (Test-Path $Key)) { throw "Key file not found: $Key" }
if ($Setup -and -not $Domain) { throw '-Setup needs -Domain (for example -Domain mandi.duckdns.org)' }

$tmp = Join-Path $env:TEMP 'surat-mandi-upload'
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory $tmp | Out-Null

Write-Host '== Packing app files'
Push-Location $root
try {
  Invoke-Native 'tar.exe' @('-czf', (Join-Path $tmp 'app.tar.gz'), 'package.json', 'package-lock.json', 'server.js', 'lib', 'public', 'scripts', 'README.md', '.env.example')
  if ($WithData) {
    Write-Host '== Making a fresh backup of this PC''s database'
    Invoke-Native 'npm.cmd' @('run', 'backup')
    $newest = Get-ChildItem (Join-Path $root 'data\backups\*.db') | Sort-Object Name | Select-Object -Last 1
    if (-not $newest) { throw 'No backup found in data\backups' }
    Copy-Item $newest.FullName (Join-Path $tmp 'mandi.db')
    $csv = Join-Path $root 'data\retail-prices.csv'
    if (Test-Path $csv) { Copy-Item $csv (Join-Path $tmp 'retail-prices.csv') }
  }
  if ($WithEnv) {
    if (-not (Test-Path (Join-Path $root '.env'))) { throw 'No .env file in the project folder' }
    Copy-Item (Join-Path $root '.env') (Join-Path $tmp 'env')
  }
} finally { Pop-Location }
Copy-Item (Join-Path $PSScriptRoot 'remote-install.sh') $tmp
Copy-Item (Join-Path $PSScriptRoot 'setup-server.sh') $tmp

Write-Host "== Uploading to $Server"
Invoke-Native 'ssh.exe' ($sshOpts + @($Server, 'rm -rf /tmp/smr && mkdir -p /tmp/smr && chmod 700 /tmp/smr'))
$files = @(Get-ChildItem -Force $tmp | ForEach-Object { $_.FullName })
Invoke-Native 'scp.exe' ($sshOpts + $files + @("${Server}:/tmp/smr/"))
Remove-Item -Recurse -Force $tmp

$remote = "sed -i 's/\r$//' /tmp/smr/*.sh"
if ($Setup) { $remote += " && sudo bash /tmp/smr/setup-server.sh '$Domain'" }
$remote += ' && bash /tmp/smr/remote-install.sh'
Invoke-Native 'ssh.exe' ($sshOpts + @($Server, $remote))

if ($Domain) { Write-Host "`nOpen https://$Domain (the first HTTPS visit can take a minute while the certificate is issued)." }
