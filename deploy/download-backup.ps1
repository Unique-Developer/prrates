# Copies the server's newest database backup and retail-prices.csv to this PC (folder server-backups\).
# Run it every week or so: a copy off the server means one lost server never loses your data.
#
#   powershell -ExecutionPolicy Bypass -File .\deploy\download-backup.ps1 -Server ubuntu@1.2.3.4 -Key $HOME\.ssh\oracle.key

param(
  [Parameter(Mandatory = $true)] [string]$Server,
  [Parameter(Mandatory = $true)] [string]$Key
)
$ErrorActionPreference = 'Stop'
$sshOpts = @('-i', $Key, '-o', 'StrictHostKeyChecking=accept-new')
$dest = Join-Path (Split-Path $PSScriptRoot -Parent) 'server-backups'
New-Item -ItemType Directory -Force $dest | Out-Null

# a fresh, consistent backup first (safe while the app runs)
& ssh.exe @sshOpts $Server 'cd /opt/surat-mandi && sudo -u mandi node --env-file-if-exists=.env scripts/backup.js'
if ($LASTEXITCODE -ne 0) { throw 'Backup on the server failed' }

$newest = (& ssh.exe @sshOpts $Server 'ls -1 /opt/surat-mandi/data/backups/*.db | tail -n 1').Trim()
if (-not $newest) { throw 'No backup found on the server' }
& scp.exe @sshOpts "${Server}:$newest" "${Server}:/opt/surat-mandi/data/retail-prices.csv" $dest
if ($LASTEXITCODE -ne 0) { throw 'Download failed' }
Write-Host "Saved to $dest"
Get-ChildItem $dest | Sort-Object LastWriteTime -Descending | Select-Object -First 5 Name, Length, LastWriteTime
