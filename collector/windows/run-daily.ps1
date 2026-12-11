# run-daily.ps1: one scheduled roster run. Pulls the newest site repo, starts Last Z if needed
# (game.launch in collector\config.local.json), collects, checks, and pushes data\roster to main.
# A run that fails its checks only updates data\roster\status.json; the published roster stays.
param(
  [string]$Python = "C:\POW713\venv\Scripts\python.exe"
)
$ErrorActionPreference = "Stop"
$collector = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $collector
$logDir = Join-Path $collector "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$transcript = Join-Path $logDir ("task-" + (Get-Date -Format "yyyy-MM-dd") + ".txt")
Start-Transcript -Path $transcript -Append | Out-Null
try {
  Set-Location $repo
  $env:PYTHONPATH = $collector
  & $Python -m pow_collector collect --publish --launch
  $code = $LASTEXITCODE
  Write-Output "pow_collector finished with exit code $code"
  exit $code
} finally {
  Stop-Transcript | Out-Null
}
