$ErrorActionPreference = 'Stop'
Get-Command node -ErrorAction Stop | Out-Null
$major = [int]((& node -p "process.versions.node.split('.')[0]") | Select-Object -First 1)
if ($major -lt 24) { throw 'RareLink requires Node.js 24 or newer.' }
& node (Join-Path $PSScriptRoot 'backend/start.mjs')
exit $LASTEXITCODE

