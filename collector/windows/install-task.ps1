# install-task.ps1: registers the daily "POW713 Roster" task for the signed-in Windows user.
# The task runs only while that user is signed in, because Last Z needs a desktop to run.
# The start time moves by a random amount each day (up to -SpreadHours after -Time), so the
# game doesn't see a request at the same minute every day. The run itself is plain Python:
# no AI model, local or paid, is involved.
# Usage: powershell -ExecutionPolicy Bypass -File install-task.ps1 -Time 06:00 -SpreadHours 3
param(
  [string]$Time = "06:00",
  [ValidateRange(0, 12)][int]$SpreadHours = 3,
  [string]$Python = "C:\POW713\venv\Scripts\python.exe",
  [string]$TaskName = "POW713 Roster"
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $Python)) { throw "Python not found at $Python. Make the venv first (see collector\README.md)." }
$script = Join-Path $PSScriptRoot "run-daily.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -Python `"$Python`""
$trigger = New-ScheduledTaskTrigger -Daily -At $Time -RandomDelay (New-TimeSpan -Hours $SpreadHours)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -MultipleInstances IgnoreNew -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Description "Collects the P0W and P0WX rosters (server 713) from Last Z and publishes them to the alliance site." -Force | Out-Null
Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName, State
Write-Output "Daily between $Time and $SpreadHours hour(s) later. Run it now with: Start-ScheduledTask -TaskName '$TaskName'"
