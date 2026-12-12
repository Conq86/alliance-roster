# run-daily.ps1: one scheduled roster run. Pulls the newest site repo, starts Last Z if needed
# (game.launch in collector\config.local.json), collects every alliance in collector\config.json,
# checks each one, and pushes data\ to main. An alliance whose run fails its checks only updates
# its own status.json; its published roster stays, and the other alliances are still saved.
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
  # Update the code before Python starts. The collector pulls again itself, but by then its own
  # code is already loaded, so without this a change merged since the last run would only take
  # effect a day late (and that run would use the new data files with the old code).
  try {
    $branch = (& git -C $repo rev-parse --abbrev-ref HEAD | Out-String).Trim()
    if ($branch -eq "main") {
      & git -C $repo pull --rebase --autostash origin main
      if ($LASTEXITCODE -ne 0) { Write-Output "git pull exit $LASTEXITCODE; running with the code already here" }
    } else {
      Write-Output "checkout is on '$branch', not main; not pulling"
    }
  } catch {
    Write-Output "git pull failed: $_; running with the code already here"
  }
  $env:PYTHONPATH = $collector
  & $Python -m pow_collector collect --publish --launch
  $code = $LASTEXITCODE
  Write-Output "pow_collector finished with exit code $code"
  exit $code
} finally {
  Stop-Transcript | Out-Null
}
