$ErrorActionPreference = "Stop"
$base = Join-Path $env:LOCALAPPDATA "GentleControlRoom\OpenHackBenchmark"
$root = Join-Path $base "OpenHack"
$fixture = Join-Path $base "fixture"
$revision = "e43e4cb2bf8d8810467b987f798304af23dbcdc1"
function Invoke-Checked([string]$exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { throw "$exe failed. Benchmark setup stopped." }
}
New-Item -ItemType Directory -Force -Path $base | Out-Null
if (!(Test-Path $root)) {
  Invoke-Checked git @("-c","core.autocrlf=false","clone","--no-checkout","https://github.com/hadriansecurity/OpenHack.git",$root)
  Invoke-Checked git @("-C",$root,"checkout","--detach",$revision)
}
$head = & git -C $root rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $head -ne $revision) { throw "Unexpected OpenHack revision; not modifying existing checkout." }
$changes = & git -C $root status --porcelain --untracked-files=no
if ($LASTEXITCODE -ne 0 -or $changes) { throw "OpenHack tracked files changed; not proceeding." }
# Resolve a real executable rather than relying on a possibly stale py launcher.
function Test-BenchmarkPython([string]$candidate) {
  if (!(Test-Path -LiteralPath $candidate -PathType Leaf) -or $candidate -match '\\WindowsApps\\') { return $false }
  try {
    & $candidate -c "import sys, venv, ensurepip; sys.exit(0 if sys.version_info >= (3, 9) else 1)" 2>$null
    return ($LASTEXITCODE -eq 0)
  } catch { return $false }
}
function Find-BenchmarkPython {
  $candidates = @()
  foreach ($name in @("python.exe","python3.exe")) {
    $candidates += @(Get-Command $name -CommandType Application -All -ErrorAction SilentlyContinue | ForEach-Object Source)
  }
  foreach ($version in @("311","312","313","314","310","39")) {
    $candidates += Join-Path $env:LOCALAPPDATA "Programs\Python\Python$version\python.exe"
  }
  # Consult launcher inventory without executing its stale default registration.
  if (Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue) {
    try {
      $candidates += @(& py.exe -0p 2>$null | ForEach-Object {
        if ($_ -match '([A-Za-z]:\\.*python\.exe)\s*$') { $Matches[1] }
      })
    } catch { }
  }
  foreach ($candidate in ($candidates | Select-Object -Unique)) {
    if (Test-BenchmarkPython $candidate) { return $candidate }
  }
  throw "No working Python 3.9+ with venv and ensurepip found. Install or repair Python, then run this installer again."
}
$python = Join-Path $root ".venv\Scripts\python.exe"
if (!(Test-BenchmarkPython $python)) {
  $basePython = Find-BenchmarkPython
  Write-Host "Using Python: $basePython"
  Invoke-Checked $basePython @("-m","venv",(Join-Path $root ".venv"))
}
# A previous pip failure may leave a virtual environment without OpenHack.
$dependenciesReady = $false
try {
  & $python -c "import openhack, jsonschema, yaml" 2>$null
  $dependenciesReady = $LASTEXITCODE -eq 0
} catch { }
if (!$dependenciesReady) {
  Invoke-Checked $python @("-m","pip","install","--editable",$root)
}
if (!(Test-Path $fixture)) {
  New-Item -ItemType Directory -Path $fixture | Out-Null
  $source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "openhack-fixture.js")).Replace("`r`n","`n")
  [IO.File]::WriteAllText((Join-Path $fixture "policy.js"),$source,[Text.UTF8Encoding]::new($false))
  Invoke-Checked git @("-C",$fixture,"init","-b","main")
  Invoke-Checked git @("-C",$fixture,"config","core.autocrlf","false")
  Invoke-Checked git @("-C",$fixture,"add","policy.js")
  Invoke-Checked git @("-C",$fixture,"-c","user.name=Benchmark","-c","user.email=benchmark@example.invalid","commit","-m","Synthetic source-only benchmark")
}
$run = Join-Path $root "runs\policy-fixture\gcr-extension-01"
$envBefore = $env:OPENHACK_ROOT
try {
  $env:OPENHACK_ROOT = $root
  Push-Location $root
  try {
    if (!(Test-Path $run)) {
      Invoke-Checked $python @("-m","openhack","init-run","policy-fixture",$fixture,"--branch","main","--run-id","gcr-extension-01")
      Invoke-Checked $python @("-m","openhack","run-recon","policy-fixture","gcr-extension-01","--expert","broken-access-control")
      Invoke-Checked $python @("-m","openhack","create-scenarios","policy-fixture","gcr-extension-01")
    }
    $prompt = Join-Path $run "scenarios\scenario-router-prompt.md"
    $text = [IO.File]::ReadAllText($prompt).Replace("`r`n","`n")
    $digest = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text))
    # Compare the canonical UTF-8 bytes without changing the upstream run artifact.
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha.ComputeHash([Convert]::FromBase64String($digest))).Replace("-","") } finally { $sha.Dispose() }
    if ($hash -ne "80909C3B68D1409212F8B7DD4A2019641FEBAF72228369DF9F436E5511C58AC8") {
      throw "Unexpected benchmark router artifact; no Codex call was made."
    }
    Write-Host "OpenHack isolated benchmark ready. One mandatory broken-access-control routing unit. Choose Route benchmark in the extension."
  } finally { Pop-Location }
} finally { $env:OPENHACK_ROOT = $envBefore }
