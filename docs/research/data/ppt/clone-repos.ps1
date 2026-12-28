param()
$base = Join-Path $env:TEMP 'ppt-eval\repos'
New-Item -ItemType Directory -Force -Path $base | Out-Null
$repos = @(
  'impress/impress.js',
  'webslides/WebSlides',
  'shower/shower',
  'bespokejs/bespoke',
  'webpro/reveal-md',
  'sinedied/backslide',
  'doersino/markdeep-slides',
  'slidekit/s6',
  'ksky521/nodeppt',
  'zweix123/jyyslide-md',
  'hugohe3/ppt-master',
  'op7418/guizang-ppt-skill',
  'lewislulu/html-ppt-skill',
  'chuspeeism/dashi-ppt-skill',
  'pipipi-pikachu/pptxtojson',
  'g21589/PPTX2HTML',
  'meshesha/PPTXjs',
  'atharva9167j/dom-to-pptx',
  'singerla/pptx-automizer',
  'scanny/python-pptx',
  'zarazhangrui/frontend-slides',
  'open-slide/open-slide',
  'mujingquan835/Dawang-ppt',
  'maaslalani/slides',
  'mfontanini/presenterm',
  'ha...'
) | Where-Object { $_ -match '/' }
$log = Join-Path $env:TEMP 'ppt-eval\clone-log.txt'
Set-Content -Path $log -Value '' -Encoding UTF8
foreach ($repo in $repos) {
  $slug = $repo.Replace('/', '__')
  $dir = Join-Path $base $slug
  if (Test-Path (Join-Path $dir '.git')) { Add-Content -Path $log -Value "SKIP $repo"; continue }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $out = git clone --depth 1 --single-branch "https://github.com/$repo.git" $dir 2>&1 | Out-String
  $sw.Stop()
  if (Test-Path (Join-Path $dir '.git')) {
    $size = (Get-ChildItem $dir -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
    $mb = [math]::Round($size / 1MB, 2)
    Add-Content -Path $log -Value ("OK {0} sec={1:N1} mb={2} files={3}" -f $repo, $sw.Elapsed.TotalSeconds, $mb, (Get-ChildItem $dir -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object).Count)
    Write-Output ("OK {0} {1:N1}s {2}MB" -f $repo, $sw.Elapsed.TotalSeconds, $mb)
  } else {
    Add-Content -Path $log -Value ("FAIL {0} sec={1:N1} err={2}" -f $repo, $sw.Elapsed.TotalSeconds, ($out -replace '\s+', ' ').Substring(0, [Math]::Min(200, $out.Length)))
    Write-Output ("FAIL {0}" -f $repo)
  }
}
Write-Output 'CLONE_DONE'
