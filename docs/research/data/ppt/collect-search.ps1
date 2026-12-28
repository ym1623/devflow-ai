param([int]$PerPage = 100)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)))
Set-Location $root
$outDir = 'docs/research/data/ppt/search'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$queries = @(
  @{ id = '01_ppt_core'; q = 'ppt in:name,description,readme' },
  @{ id = '02_ai_presentation'; q = 'AI presentation in:description,readme' },
  @{ id = '03_presentation_generator'; q = 'presentation generator in:name,description,readme' },
  @{ id = '04_slide_generator'; q = 'slide generator in:name,description,readme' },
  @{ id = '05_topic_presentation_slides'; q = 'topic:presentation topic:slides' },
  @{ id = '06_topic_powerpoint'; q = 'topic:powerpoint' },
  @{ id = '07_pptx_core'; q = 'pptx in:name,description,readme' },
  @{ id = '08_pptx_libs'; q = 'python-pptx in:description,readme' },
  @{ id = '09_markdown_slides'; q = 'markdown slides in:description,readme' },
  @{ id = '10_slide_frameworks'; q = 'slidev in:description,readme' },
  @{ id = '11_marp'; q = 'marp in:description,readme' },
  @{ id = '12_reveal'; q = 'reveal.js in:description,readme' },
  @{ id = '13_powerpoint_automation'; q = 'powerpoint automation in:description,readme' },
  @{ id = '14_ai_slides'; q = 'AI slides in:description,readme' },
  @{ id = '15_llm_presentation'; q = 'llm presentation in:description,readme' },
  @{ id = '16_chinese_ppt'; q = '幻灯片 in:description,readme' },
  @{ id = '17_slide_template'; q = 'slide template in:description,readme' },
  @{ id = '18_html_to_pptx'; q = 'pptx export in:description,readme' },
  @{ id = '19_pptagent'; q = 'PPTAgent OR AutoPPT OR chatppt in:name,description,readme' },
  @{ id = '20_infochart'; q = 'infographic presentation generator in:description,readme' }
)
$summary = @()
foreach ($item in $queries) {
  $url = 'search/repositories?q=' + [uri]::EscapeDataString($item.q) + '&sort=stars&order=desc&per_page=' + $PerPage
  $ok = $false
  $lastErr = ''
  for ($attempt = 1; $attempt -le 3 -and -not $ok; $attempt++) {
    $raw = gh api $url 2>&1 | Out-String
    try {
      $json = $raw | ConvertFrom-Json
      if ($json.total_count -ne $null -and $json.items) {
        $raw | Set-Content -Path (Join-Path $outDir ($item.id + '.json')) -Encoding UTF8
        $summary += [pscustomobject]@{
          id = $item.id; q = $item.q; fetched_at = $stamp; total_count = $json.total_count; returned = $json.items.Count; attempt = $attempt; file = $item.id + '.json'
        }
        Write-Output ("OK {0} total={1} returned={2}" -f $item.id, $json.total_count, $json.items.Count)
        $ok = $true
      } else {
        $lastErr = $raw.Substring(0, [Math]::Min(200, $raw.Length))
      }
    } catch {
      $lastErr = $raw.Substring(0, [Math]::Min(200, $raw.Length))
    }
    if (-not $ok) { Start-Sleep -Seconds (8 * $attempt) }
  }
  if (-not $ok) { Write-Output ("FAIL {0}: {1}" -f $item.id, $lastErr) }
  Start-Sleep -Seconds 2
}
$summary | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $outDir 'index.json') -Encoding UTF8
$summary | Export-Csv -Path (Join-Path $outDir 'index.csv') -NoTypeInformation -Encoding UTF8
Write-Output 'DONE'
