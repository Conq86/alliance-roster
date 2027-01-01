# run-daily.ps1: one try of the scheduled crawl. The task calls it hourly through the day.
# Pulls the newest site repo, asks `pow_collector due` whether a part of today's crawl is due now
# (this sends nothing to the game), and if so runs that one part (collect --scheduled): the member
# lists in the morning, then the map sweep, the leaderboards and the watchlist in their own slots
# through the day (schedule.slots in collector\config.json, parts.py), starting
# Last Z first when it isn't open (game.launch in collector\config.local.json). Every failure,
# whatever the stage, is written to each alliance's status.json and pushed, so the site and the
# cloud health check (.github/workflows/roster-health.yml) see it.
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
  Write-Output ("--- try at {0} ---" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"))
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
      Write-Output "checkout is on '$branch', not main; not pulling (the run will record this as a failure)"
    }
  } catch {
    Write-Output "git pull failed: $_; running with the code already here"
  }
  $env:PYTHONPATH = $collector
  & $Python -m pow_collector due
  $due = $LASTEXITCODE
  if ($due -eq 10) { exit 0 }
  if ($due -ne 0) { Write-Output "due check exit $due; trying the run anyway" }
  & $Python -m pow_collector collect --publish --launch --scheduled
  $code = $LASTEXITCODE
  Write-Output "pow_collector finished with exit code $code"
  exit $code
} finally {
  Stop-Transcript | Out-Null
}
