# Install the tested, unmodified portable distributions for recorded traffic only.
$ErrorActionPreference = "Stop"
$base = Join-Path $env:LOCALAPPDATA 'GentleControlRoom\PassiveTools'
New-Item -ItemType Directory -Force -Path $base | Out-Null
function Install-PassiveArchive([string]$Url, [string]$Digest, [string]$Directory) {
    $archive = Join-Path $base ([IO.Path]::GetFileName($Url))
    if (!(Test-Path -LiteralPath $archive)) {
        curl.exe --fail --silent --show-error --location --retry 2 --output $archive $Url
        if ($LASTEXITCODE) { throw "Download failed for $Url" }
    }
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $Digest) {
        throw "SHA-256 mismatch for $archive"
    }
    if (!(Test-Path -LiteralPath (Join-Path $base $Directory))) {
        tar.exe -xf $archive -C $base
        if ($LASTEXITCODE) { throw "Could not extract $archive" }
    }
}
Install-PassiveArchive 'https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.21.1%2B2/OpenJDK17U-jre_x64_windows_hotspot_17.0.21.1_2.zip' '739d8f2fd286dc2736d55cc8c9260980baefd275ad48cda242335bb0f08e0795' 'jdk-17.0.21.1+2-jre'
Install-PassiveArchive 'https://github.com/zaproxy/zaproxy/releases/download/v2.17.1/ZAP_2.17.1_Crossplatform.zip' '128968bed4afebc7bc4d6170d34d31927f69e2b52913b164450c8567eef7100e' 'ZAP_2.17.1'
