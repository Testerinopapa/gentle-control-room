# Explicit opt-in: installs a pinned upstream Beads CLI and initializes a
# private, separate local store. No repository files or Git remotes are used.
$ErrorActionPreference = "Stop"
$root = Join-Path $env:LOCALAPPDATA "GentleControlRoom\ProjectMemory"
$exe = Join-Path $root "bd.exe"
$marker = Join-Path $root "enabled-v1.4.0"
$version = "1.4.0"
$sha256 = "7cef7c45c1b6fc9a9c21ab7764f1f0b95fcbc23395bcbb89bb128104b7af0277"
New-Item -ItemType Directory -Path $root -Force | Out-Null
if (!(Test-Path $exe)) {
  $temp = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $temp | Out-Null
  try {
    $archive = Join-Path $temp "beads.zip"
    Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/gastownhall/beads/releases/download/v$version/beads_${version}_windows_amd64.zip" -OutFile $archive
    if ((Get-FileHash $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $sha256) { throw "Beads release checksum mismatch." }
    Expand-Archive -LiteralPath $archive -DestinationPath $temp
    $binary = @(Get-ChildItem -LiteralPath $temp -Recurse -File -Filter bd.exe)
    if ($binary.Count -ne 1) { throw "Expected one bd.exe in the verified release." }
    Copy-Item -LiteralPath $binary[0].FullName -Destination $exe
  } finally { Remove-Item -LiteralPath $temp -Recurse -Force }
}
function Invoke-Beads([string[]]$ArgsList) {
  & $exe @ArgsList
  if ($LASTEXITCODE -ne 0) { throw "Beads command failed: $($ArgsList[0])" }
}
$old = @{}
Get-ChildItem Env: | Where-Object { $_.Name -match '^(BD_|BEADS_|DOLT_)' } | ForEach-Object {
  $old[$_.Name] = $_.Value
  Remove-Item -LiteralPath ("Env:" + $_.Name)
}
$env:BEADS_DIR = Join-Path $root ".beads"
Push-Location $root
try {
  $reported = (& $exe version | Out-String)
  if ($LASTEXITCODE -ne 0 -or $reported -notmatch '\b1\.4\.0\b') { throw "Expected pinned Beads version 1.4.0; existing store not migrated." }
  Invoke-Beads @("init", "--init-if-missing", "--quiet", "--stealth", "--skip-hooks", "--skip-agents", "--non-interactive", "--prefix", "gcr")
  Invoke-Beads @("config", "set", "dolt.local-only", "true")
  Invoke-Beads @("remember", "GCR installation self-check", "--key", "gcr-install-check", "--json") | Out-Null
  $result = (Invoke-Beads @("recall", "gcr-install-check", "--json") | Out-String | ConvertFrom-Json)
  if (!$result.found -or $result.value -ne "GCR installation self-check") { throw "Beads memory roundtrip failed." }
  Invoke-Beads @("forget", "gcr-install-check", "--json") | Out-Null
  Set-Content -LiteralPath $marker -Value $version -Encoding Ascii
  Write-Host "Beads local memory enabled; roundtrip passed. No Codex calls were made."
} finally {
  Pop-Location
  Remove-Item Env:BEADS_DIR -ErrorAction SilentlyContinue
  foreach ($name in $old.Keys) { Set-Item -LiteralPath ("Env:" + $name) -Value $old[$name] }
}
