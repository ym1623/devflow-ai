param()
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)))
Set-Location $root
$dataDir = 'docs/research/data/ppt'
$metaDir = Join-Path $dataDir 'meta'
$readmeDir = Join-Path $dataDir 'readmes'
New-Item -ItemType Directory -Force -Path $metaDir, $readmeDir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$curated = Get-Content (Join-Path $dataDir 'curated.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$results = @()
foreach ($item in $curated) {
  $repo = $item.repo
  $slug = $repo.Replace('/', '__')
  $metaPath = Join-Path $metaDir ($slug + '.json')
  $readmePath = Join-Path $readmeDir ($slug + '.md')
  if (-not (Test-Path $metaPath)) {
    $raw = gh api "repos/$repo" 2>&1 | Out-String
    $raw | Set-Content -Path $metaPath -Encoding UTF8
    Start-Sleep -Milliseconds 120
  }
  if (-not (Test-Path $readmePath)) {
    $rawMd = gh api "repos/$repo/readme" -H 'Accept: application/vnd.github.raw' 2>&1 | Out-String
    $rawMd | Set-Content -Path $readmePath -Encoding UTF8
    Start-Sleep -Milliseconds 120
  }
  try {
    $meta = Get-Content $metaPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $mdLen = if (Test-Path $readmePath) { (Get-Item $readmePath).Length } else { 0 }
    $results += [pscustomobject]@{ repo = $repo; fetched_at = $stamp; stars = $meta.stargazers_count; license = $meta.license.spdx_id; language = $meta.language; pushed_at = $meta.pushed_at; archived = $meta.archived; readme_bytes = $mdLen }
    Write-Output ("OK {0} stars={1} readme={2}" -f $repo, $meta.stargazers_count, $mdLen)
  } catch {
    Write-Output ("FAIL {0}: {1}" -f $repo, $_.Exception.Message)
  }
}
$results | ConvertTo-Json -Depth 3 | Set-Content -Path (Join-Path $dataDir 'meta-summary.json') -Encoding UTF8
$results | Export-Csv -Path (Join-Path $dataDir 'meta-summary.csv') -NoTypeInformation -Encoding UTF8
Write-Output 'DONE'
