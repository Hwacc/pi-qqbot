#requires -Version 5.1
param(
  [string]$TaskName = "pi-qqbot",
  [string]$Wrapper = (Join-Path $PSScriptRoot "run-qqbot.ps1")
)
$ErrorActionPreference = "Stop"

# Registers a per-user logon scheduled task that runs the QQ bridge in foreground mode.
# Run PowerShell as the current user; if Register-ScheduledTask needs elevation, use
# Task Scheduler to create a "At log on" task with the same arguments.
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Wrapper`" run"
$trigger = New-ScheduledTaskTrigger -AtLogOn
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description "Pi QQ bot personal assistant gateway" -Force
Write-Host "Registered scheduled task '$TaskName'. Start it with: Start-ScheduledTask -TaskName '$TaskName'" -ForegroundColor Green
Write-Host "Or start manually in foreground: powershell -ExecutionPolicy Bypass -File `"$Wrapper`" run"
