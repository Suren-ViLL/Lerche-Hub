# Windows release of Lerche Hub. Only a stable location may own hooks.
param([string]$Destination = "$PSScriptRoot\..\..\..\Lerche Hub")
$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot\..\.."
try {
    $out = [IO.Path]::GetFullPath($Destination)
    if ($out -match '[/\\]target([/\\]|$)') { throw "Choose a location outside target." }
    $env:LERCHE_FIXED_EXE = Join-Path $out "Lerche Hub.exe"
    $resources = "src\apps\desktop\src-tauri\resources"
    New-Item -ItemType Directory -Force -Path $out,$resources | Out-Null
    Push-Location src/apps/desktop
    try {
        & .\node_modules\.bin\vite.cmd build
        if ($LASTEXITCODE) { throw 'Frontend build failed' }
    } finally { Pop-Location }
    cargo build --locked --release -p agent-hud-engine
    if ($LASTEXITCODE) { throw 'Engine build failed' }
    cargo build --release --manifest-path src/apps/acp/Cargo.toml --target-dir target --locked
    if ($LASTEXITCODE) { throw 'ACP build failed' }
    foreach ($name in 'agent-hud-engine.exe','agent-hud-acp.exe') {
        Copy-Item -LiteralPath "target\release\$name" -Destination $resources
    }
    $temp = Join-Path ([IO.Path]::GetTempPath()) ("lerche-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $temp | Out-Null
    $source = (Resolve-Path src/apps/mcp/src/index.ts).Path
    $bun = (Get-Command bun.exe).Source
    Copy-Item -LiteralPath $bun -Destination $temp
    Push-Location $temp
    try {
        & .\bun.exe build --compile --target=bun-windows-x64 $source --outfile agent-hud-mcp.exe
        if ($LASTEXITCODE) { throw 'MCP build failed' }
    } finally { Pop-Location }
    Copy-Item -LiteralPath "$temp\agent-hud-mcp.exe" -Destination $resources
    cargo build --release --locked -p agent-hud --features tauri/custom-protocol
    if ($LASTEXITCODE) { throw 'Desktop build failed' }
    Copy-Item -LiteralPath target\release\agent-hud.exe -Destination $env:LERCHE_FIXED_EXE
    foreach ($name in 'agent-hud-engine.exe','agent-hud-acp.exe','agent-hud-mcp.exe') {
        Copy-Item -LiteralPath "$resources\$name" -Destination $out
    }
    Copy-Item -LiteralPath 'LICENSE','LERCHE.md' -Destination $out
    Set-Content -Encoding ascii -LiteralPath "$out\演示.cmd" -Value '@start "" "%~dp0Lerche Hub.exe" --demo'
    Write-Output $env:LERCHE_FIXED_EXE
} finally { Pop-Location }
