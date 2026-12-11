# install-task.ps1: registers the daily "POW713 Roster" task for the signed-in Windows user.
# The task runs only while that user is signed in, because Last Z needs a desktop to run.
# Usage: powershell -ExecutionPolicy Bypass -File install-task.ps1 -Time 06:30
param(
  [string]$Time = "06:30",
  [string]$Python = "C:\POW713\venv\Scripts\python.exe",
  [string]$TaskName = "POW713 Roster"
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $Python)) { throw "Python not found at $Python. Make the venv first (see collector\README.md)." }
$script = Join-Path $PSScriptRoot "run-daily.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -Python `"$Python`""
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
  -MultipleInstances IgnoreNew -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Description "Collects the P0W 713 roster from Last Z and publishes it to the alliance site." -Force | Out-Null
Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName, State
Write-Output "Daily at $Time. Run it now with: Start-ScheduledTask -TaskName '$TaskName'"
