[CmdletBinding()]
param(
  [ValidateSet('default', 'deep6', 'ws2')]
  [string]$Profile = 'default',
  [string]$JavaPath = ''
)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$formal = Split-Path $here -Parent
$root = Split-Path $formal -Parent
$toolJar = Join-Path $root 'tools\tlaplus\tla2tools.jar'
$configName = switch ($Profile) {
  'deep6' { 'MemoryForum.deep6.cfg' }
  'ws2'   { 'MemoryForum.ws2.cfg' }
  default { 'MemoryForum.cfg' }
}
$cfg = Join-Path $here $configName
$tla = Join-Path $here 'MemoryForum.tla'
$logDir = Join-Path $here 'results'
$log = Join-Path $logDir ("tlc-{0}.log" -f $Profile)

if (-not (Test-Path -LiteralPath $toolJar)) { throw "Missing TLA+ tools: $toolJar" }
if (-not (Test-Path -LiteralPath $cfg)) { throw "Missing config: $cfg" }

$java = $null
if ($JavaPath) {
  if (-not (Test-Path -LiteralPath $JavaPath)) { throw "Java not found: $JavaPath" }
  $java = $JavaPath
}
if (-not $java) {
  $cmd = Get-Command java -ErrorAction SilentlyContinue
  if ($cmd) { $java = $cmd.Source }
}
if (-not $java -and $env:JAVA_HOME) {
  $candidate = Join-Path $env:JAVA_HOME 'bin\java.exe'
  if (Test-Path -LiteralPath $candidate) { $java = $candidate }
}
if (-not $java) {
  $jdkRoot = Join-Path $HOME '.jdks'
  if (Test-Path -LiteralPath $jdkRoot) {
    $candidate = Get-ChildItem -LiteralPath $jdkRoot -Directory -ErrorAction SilentlyContinue |
      ForEach-Object { Join-Path $_.FullName 'bin\java.exe' } |
      Where-Object { Test-Path -LiteralPath $_ } |
      Select-Object -First 1
    if ($candidate) { $java = $candidate }
  }
}
if (-not $java) { throw 'Java not found. Install Java 11+ or set JAVA_HOME / pass -JavaPath.' }

New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$metaDir = Join-Path $env:TEMP ("dsh-forum-memory-tlc-{0}" -f $Profile)
if (Test-Path -LiteralPath $metaDir) { Remove-Item -LiteralPath $metaDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $metaDir | Out-Null

Push-Location $here
try {
  Write-Output "TLA+ profile: $Profile"
  Write-Output "Java: $java"
  Write-Output "Spec: $tla"
  Write-Output "Config: $cfg"
  & $java "-Djava.io.tmpdir=$metaDir" -XX:+UseParallelGC -Xmx4g -cp $toolJar tlc2.TLC -config $cfg -workers 4 -metadir $metaDir $tla 2>&1 |
    Tee-Object -FilePath $log
  $code = $LASTEXITCODE
  if ($code -ne 0) { exit $code }
} finally {
  Pop-Location
  if (Test-Path -LiteralPath $metaDir) { Remove-Item -LiteralPath $metaDir -Recurse -Force }
}
