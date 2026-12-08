# Full verification (Windows): static check, unit tests, integration tests.
# End-to-end stays opt-in: $env:E2E=1; scripts/test.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (Test-Path .env) {
  Get-Content .env | Where-Object { $_ -match '^\s*[^#].*=' } | ForEach-Object {
    $name, $value = $_ -split '=', 2
    [Environment]::SetEnvironmentVariable($name.Trim(), $value.Trim(), 'Process')
  }
}

Write-Host '== check ==' -ForegroundColor Cyan
node scripts/check.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '== unit + integration ==' -ForegroundColor Cyan
node --test "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($env:E2E -eq '1') {
  Write-Host '== e2e (renders a real video) ==' -ForegroundColor Cyan
  node --test "tests/e2e/*.test.mjs"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host 'all checks passed' -ForegroundColor Green
