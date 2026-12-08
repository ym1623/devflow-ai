# Start the API + static frontend in watch mode (Windows).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (Test-Path .env) {
  Get-Content .env | Where-Object { $_ -match '^\s*[^#].*=' } | ForEach-Object {
    $name, $value = $_ -split '=', 2
    [Environment]::SetEnvironmentVariable($name.Trim(), $value.Trim(), 'Process')
  }
}

$nodeVersion = (node --version).TrimStart('v')
$parts = $nodeVersion.Split('.')
if ([int]$parts[0] -lt 23 -or ([int]$parts[0] -eq 23 -and [int]$parts[1] -lt 6)) {
  throw "Node >= 23.6 is required (found $nodeVersion)"
}

if (-not (Test-Path .tools\ffmpeg) -and -not $env:FFMPEG_PATH) {
  Write-Host '! ffmpeg not found in .tools/ — run scripts/setup-tools.ps1 first' -ForegroundColor Yellow
}

$port = if ($env:PORT) { $env:PORT } else { '8787' }
$host_ = if ($env:HOST) { $env:HOST } else { '127.0.0.1' }
Write-Host "→ http://${host_}:${port}/" -ForegroundColor Green

node --watch backend/src/server.ts
