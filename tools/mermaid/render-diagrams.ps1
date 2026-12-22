[CmdletBinding()]
param(
  [string]$ChromePath = ''
)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$toolsDir = Split-Path $here -Parent
$root = Split-Path $toolsDir -Parent
$diagramDir = Join-Path $root 'docs\diagrams'

if (-not (Test-Path -LiteralPath $diagramDir)) { throw "Missing diagram directory: $diagramDir" }

if (-not $ChromePath) { $ChromePath = $env:CHROME_PATH }
if (-not $ChromePath) {
  $candidates = @(
    'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
  )
  $ChromePath = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
if (-not $ChromePath -or -not (Test-Path -LiteralPath $ChromePath)) {
  throw 'Chrome/Edge not found. Pass -ChromePath or set CHROME_PATH.'
}

$tmp = Join-Path $env:TEMP 'forum-memory-mermaid-render'
if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

try {
  $utf8 = [System.Text.UTF8Encoding]::new($false)
  $puppeteer = @{
    executablePath = $ChromePath
    headless = $true
    args = @('--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage')
  } | ConvertTo-Json -Depth 5
  [IO.File]::WriteAllText((Join-Path $tmp 'puppeteer.json'), $puppeteer, $utf8)

  $config = @{
    theme = 'default'
    themeVariables = @{ fontFamily = 'Segoe UI, Microsoft YaHei, Arial, sans-serif'; fontSize = '15px' }
    flowchart = @{ htmlLabels = $true; nodeSpacing = 28; rankSpacing = 38; padding = 10; wrappingWidth = 320; useMaxWidth = $false }
    er = @{ useMaxWidth = $false; minEntityWidth = 160; entityPadding = 14; fontSize = 14 }
  } | ConvertTo-Json -Depth 8
  [IO.File]::WriteAllText((Join-Path $tmp 'mermaid-config.json'), $config, $utf8)

  $sources = Get-ChildItem -LiteralPath $diagramDir -Filter '*.mmd' -File
  if (-not $sources) { throw "No .mmd files in $diagramDir" }

  foreach ($source in $sources) {
    $target = [IO.Path]::ChangeExtension($source.FullName, '.png')
    Write-Output "Rendering $($source.Name) -> $(Split-Path $target -Leaf)"
    & npx -y '@mermaid-js/mermaid-cli@12.2.0' -i $source.FullName -o $target `
      -p (Join-Path $tmp 'puppeteer.json') -c (Join-Path $tmp 'mermaid-config.json') `
      -b '#ffffff' -s 2 --size 1800
    if ($LASTEXITCODE -ne 0) { throw "mermaid-cli failed for $($source.Name) (exit $LASTEXITCODE)" }
  }
} finally {
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
}
