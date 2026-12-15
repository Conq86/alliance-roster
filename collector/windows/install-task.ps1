# install-task.ps1: registers the daily "POW713 Roster" task for the signed-in Windows user, on a PC
# where PersonalAI does not already schedule the crawl (it refuses if \PersonalAI\pow713-roster exists).
#
# How the schedule works (so one closed game, sleep or missed hour no longer costs a whole day):
# - First try each day at -Time plus a random delay of up to -SpreadMinutes, so the game doesn't
#   see a request at the same minute every day.
# - Then the task fires again every hour for -RetryForHours hours. Each try first asks
#   `pow_collector due`, which sends nothing to the game; once every alliance has been read today
#   (or today's game attempts are used up) the rest of the day's tries exit at once.
# - It also fires 10 minutes after you sign in, and wakes the PC from sleep (when Windows allows
#   wake timers), and a try missed while the PC was off runs as soon as it is back.
# - The run starts Last Z itself when it isn't open (game.launch in collector\config.local.json),
#   refuses to read with any account but the spare one, and closes the game again if it started it.
# The run itself is plain Python: no AI model, local or paid, is involved.
# Usage: powershell -ExecutionPolicy Bypass -File install-task.ps1 [-Time 06:00] [-SpreadMinutes 40] [-RetryForHours 16]
param(
  [string]$Time = "06:00",
  [ValidateRange(0, 59)][int]$SpreadMinutes = 40,
  [ValidateRange(1, 17)][int]$RetryForHours = 16,
  [string]$Python = "C:\POW713\venv\Scripts\python.exe",
  [string]$TaskName = "POW713 Roster"
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $Python)) { throw "Python not found at $Python. Make the venv first (see collector\README.md)." }
$collector = Split-Path -Parent $PSScriptRoot

# The scheduled run must be able to start the game by itself. Without game.launch, every day the
# game happens to be closed is a lost day (that is what happened on 2026-12-14), so refuse to install.
$local = Join-Path $collector "config.local.json"
if (-not (Test-Path $local)) {
  throw "collector\config.local.json is missing. Create it with the game's path, e.g. { `"game`": { `"launch`": `"C:\\...\\Last Z\\Last Z.exe`" } } (see collector\README.md)."
}
$localCfg = Get-Content $local -Raw | ConvertFrom-Json
$launch = $localCfg.game.launch
if (-not $launch) { throw "game.launch is not set in collector\config.local.json. The daily run needs it to open Last Z by itself." }
if (-not (Test-Path $launch)) { throw "game.launch points to $launch, which does not exist." }
# Started directly, Survival.exe quits itself at its update check; the Last Z.exe stub (what the
# desktop shortcut opens) runs that check and then starts the game. Seen on 2026-12-14.
if ((Split-Path -Leaf $launch) -ieq "Survival.exe") {
  throw "game.launch points to Survival.exe, which quits itself at the update check when started directly. Point it at the Last Z.exe launcher stub instead (the file the desktop shortcut opens, e.g. $env:LOCALAPPDATA\Last Z\Last Z.exe)."
}
# One crawl task per PC: where PersonalAI schedules the crawl (its pow713-roster job), change the
# schedule there instead of adding a second task.
$personalAiTask = Get-ScheduledTask -TaskPath "\PersonalAI\" -TaskName "pow713-roster" -ErrorAction SilentlyContinue
if ($personalAiTask) {
  throw "PersonalAI already schedules the crawl (task \PersonalAI\pow713-roster). Change its schedule in PersonalAI's schedules\jobs.json instead of installing a second task."
}
if (-not $localCfg.game.observer_uid) {
  Write-Warning "game.observer_uid is not set. Runs still refuse an account that is in P0W or P0WX, but pinning the spare account's player ID (shown by 'python -m pow_collector check') is safer."
}

$script = Join-Path $PSScriptRoot "run-daily.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -Python `"$Python`""

$daily = New-ScheduledTaskTrigger -Daily -At $Time -RandomDelay (New-TimeSpan -Minutes $SpreadMinutes)
$daily.Repetition = (New-ScheduledTaskTrigger -Once -At $Time -RepetitionInterval (New-TimeSpan -Hours 1) `
  -RepetitionDuration (New-TimeSpan -Hours $RetryForHours)).Repetition
$logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$logon.Delay = "PT10M"

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -MultipleInstances IgnoreNew -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries -DontStopOnIdleEnd
# Interactive: Last Z needs the signed-in desktop, so the task runs while this user is signed in
# (a locked screen is fine). Signed out means no run; the cloud health check then reports it.
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($daily, $logon) -Settings $settings `
  -Principal $principal -Description "Collects the P0W and P0WX rosters (server 713) from Last Z and publishes them to the alliance site. Tries hourly until the day's read succeeds." -Force | Out-Null

$task = Get-ScheduledTask -TaskName $TaskName
$info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Output ("Task '{0}' is {1}. Next run: {2}" -f $TaskName, $task.State, $info.NextRunTime)
Write-Output "Daily from $Time (plus up to $SpreadMinutes min), retrying hourly for $RetryForHours h until the day's read works, and 10 min after sign-in."

# WakeToRun only works when the power plan allows wake timers. Report it; changing it is your call.
$wake = (powercfg /q SCHEME_CURRENT SUB_SLEEP RTCWAKE 2>$null | Select-String "Current AC Power Setting Index") -replace '.*:\s*', ''
if ($wake -and [Convert]::ToInt32($wake.Trim(), 16) -eq 0) {
  Write-Warning "Wake timers are off in this power plan, so a sleeping PC won't wake for the run (it runs when the PC next wakes). To allow them: Settings > System > Power > Additional power settings > Change plan settings > Change advanced power settings > Sleep > Allow wake timers > Enable."
}
Write-Output "Run it now with: Start-ScheduledTask -TaskName '$TaskName'"
