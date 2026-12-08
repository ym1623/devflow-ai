# Link the local toolchain (ffmpeg, Python venv, Wav2Lip checkpoints) into .tools/.
# Everything here is gitignored; the repository only stores source code.
#
#   .\scripts\setup-tools.ps1
#   .\scripts\setup-tools.ps1 -From 'D:\path\to\tools'
#
param(
  [string]$From = $env:VOICESTAGE_LEGACY_TOOLS
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $From) {
  $sibling = Join-Path (Split-Path -Parent $root) 'dsharness\tools'
  if (Test-Path $sibling) { $From = $sibling }
}

New-Item -ItemType Directory -Force -Path .tools | Out-Null

if (-not $From -or -not (Test-Path $From)) {
  Write-Host 'No source toolchain found.' -ForegroundColor Yellow
  Write-Host 'Provide one with -From <path>, or install manually into .tools/:'
  Write-Host '  .tools/ffmpeg/bin/ffmpeg.exe'
  Write-Host '  .tools/pyenv/Scripts/python.exe  (with Pillow installed)'
  exit 1
}

Write-Host "source toolchain: $From"

foreach ($name in @('ffmpeg', 'pyenv', 'wav2lip')) {
  $target = Join-Path $From $name
  $link = Join-Path $root ".tools\$name"
  if (-not (Test-Path $target)) {
    Write-Host "  - ${name}: not in source, skipped"
    continue
  }
  if (Test-Path $link) {
    Write-Host "  - ${name}: already linked"
    continue
  }
  New-Item -ItemType Junction -Path $link -Target $target | Out-Null
  Write-Host "  - ${name}: linked" -ForegroundColor Green
}

$ffmpeg = Join-Path $root '.tools\ffmpeg\bin\ffmpeg.exe'
if (Test-Path $ffmpeg) {
  $version = & $ffmpeg -version 2>&1 | Select-Object -First 1
  Write-Host "ffmpeg: $version"
}

$python = Join-Path $root '.tools\pyenv\Scripts\python.exe'
if (Test-Path $python) {
  $version = & $python --version 2>&1
  Write-Host "python: $version"
  $pillow = & $python -c "import PIL; print(PIL.__version__)" 2>&1
  Write-Host "pillow: $pillow"
}

Write-Host 'toolchain ready' -ForegroundColor Green
