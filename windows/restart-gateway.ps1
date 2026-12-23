#requires -Version 5.1
param(
	[int]$OldPid = 0,
	[int]$StartDelaySeconds = 12,
	[int]$ReadyTimeoutSeconds = 60,
	[switch]$Detached
)

$ErrorActionPreference = 'Stop'
$root = Join-Path $env:USERPROFILE '.pi\qqbot'
$restartLog = Join-Path $root 'restart-gateway.log'
$gatewayLog = Join-Path $root 'gateway.log'
$configPath = if ($env:PI_QQBOT_CONFIG) { $env:PI_QQBOT_CONFIG } else { Join-Path $root 'pi-qqbot.json' }
$vbs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\pi-qqbot-gateway.vbs'

function Write-Log([string]$message) {
	Add-Content -LiteralPath $restartLog -Value ('[{0}] {1}' -f (Get-Date -Format 's'), $message)
}

function Expand-Home([string]$path) {
	if ($path -eq '~') { return $env:USERPROFILE }
	if ($path -match '^~[\\/](.*)$') { return (Join-Path $env:USERPROFILE $Matches[1]) }
	return $path
}

function Test-InsideGateway {
	if ($Detached -or $env:PI_QQBOT_DETACHED -eq '1') { return $false }
	$processes = @{}
	foreach ($p in Get-CimInstance Win32_Process -ErrorAction SilentlyContinue) { $processes[[int]$p.ProcessId] = $p }
	$current = [int]$PID
	for ($i = 0; $i -lt 16; $i++) {
		$proc = $processes[$current]
		if (-not $proc) { break }
		$parentId = [int]$proc.ParentProcessId
		if ($parentId -le 0) { break }
		$parent = $processes[$parentId]
		if ($parent -and $parent.Name -eq 'node.exe' -and $parent.CommandLine -match 'pi-qqbot') { return $true }
		$current = $parentId
	}
	return $false
}

function Get-GatewayProcess {
	Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
		Where-Object { $_.CommandLine -match 'pi-qqbot' } |
		Select-Object -First 1
}

try {
	if (Test-InsideGateway) {
		$argList = @(
			'-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass',
			'-File', ('"{0}"' -f $PSCommandPath),
			'-Detached',
			'-StartDelaySeconds', "$StartDelaySeconds",
			'-ReadyTimeoutSeconds', "$ReadyTimeoutSeconds"
		)
		if ($OldPid -gt 0) { $argList += @('-OldPid', "$OldPid") }
		$previousDetached = $env:PI_QQBOT_DETACHED
		$env:PI_QQBOT_DETACHED = '1'
		try {
			Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -WindowStyle Hidden
		} finally {
			if ($null -eq $previousDetached) { Remove-Item Env:\PI_QQBOT_DETACHED -ErrorAction SilentlyContinue }
			else { $env:PI_QQBOT_DETACHED = $previousDetached }
		}
		Write-Output "Detected running inside the gateway process; restart scheduled in background (~${StartDelaySeconds}s delay). Log: $restartLog"
		exit 0
	}

	if ($StartDelaySeconds -gt 0) { Start-Sleep -Seconds $StartDelaySeconds }

	$stateDir = Join-Path $root 'state'
	if (Test-Path -LiteralPath $configPath) {
		try {
			$cfg = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
			if ($cfg.stateDir -is [string] -and $cfg.stateDir.Trim()) { $stateDir = Expand-Home $cfg.stateDir.Trim() }
		} catch {
			Write-Log "config parse failed: $($_.Exception.Message)"
		}
	}
	$pidFile = Join-Path $stateDir 'bot.pid'

	if ($OldPid -le 0 -and (Test-Path -LiteralPath $pidFile)) {
		try { $OldPid = [int](Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json).pid }
		catch { Write-Log "pid file unreadable: $($_.Exception.Message)" }
	}

	if ($OldPid -gt 0) {
		$oldProc = Get-CimInstance Win32_Process -Filter "ProcessId=$OldPid" -ErrorAction SilentlyContinue
		if (-not $oldProc) {
			Write-Log "old pid $OldPid not running"
		} elseif ($oldProc.Name -ne 'node.exe' -or $oldProc.CommandLine -notmatch 'pi-qqbot') {
			Write-Log "refusing to stop pid $OldPid (not a pi-qqbot node process)"
		} else {
			Write-Log "stopping old gateway pid $OldPid"
			Stop-Process -Id $OldPid -Force -ErrorAction SilentlyContinue
			$deadline = (Get-Date).AddSeconds(5)
			while ((Get-Date) -lt $deadline -and (Get-Process -Id $OldPid -ErrorAction SilentlyContinue)) {
				Start-Sleep -Milliseconds 200
			}
			if (Get-Process -Id $OldPid -ErrorAction SilentlyContinue) {
				Write-Log "old pid $OldPid still alive after 5s"
			} else {
				Write-Log "old pid $OldPid stopped"
			}
		}
	}

	if (-not (Test-Path -LiteralPath $vbs)) {
		Write-Log "startup vbs missing: $vbs"
		exit 1
	}

	$logFiles = @($gatewayLog, (Join-Path $stateDir 'bot.log'), (Join-Path $stateDir 'service.log'))
	$before = @{}
	foreach ($file in $logFiles) {
		$before[$file] = @(Get-Content -LiteralPath $file -ErrorAction SilentlyContinue).Count
	}

	Write-Log "starting new gateway via startup vbs"
	& wscript.exe $vbs

	$deadline = (Get-Date).AddSeconds($ReadyTimeoutSeconds)
	$newPid = 0
	$ready = $false
	while ((Get-Date) -lt $deadline) {
		Start-Sleep -Milliseconds 500
		$proc = Get-GatewayProcess
		if ($proc) { $newPid = [int]$proc.ProcessId }
		$sawReady = $false
		foreach ($file in $logFiles) {
			$lines = @(Get-Content -LiteralPath $file -ErrorAction SilentlyContinue)
			if ($lines.Count -gt $before[$file] -and @($lines | Select-Object -Skip $before[$file]) -match 'gateway READY') {
				$sawReady = $true
				break
			}
		}
		if ($newPid -gt 0 -and $sawReady) {
			$ready = $true
			break
		}
	}

	if ($ready) {
		Write-Log "new gateway ready pid=$newPid"
	} else {
		Write-Log "new gateway not ready after ${ReadyTimeoutSeconds}s (pid=$newPid)"
		exit 1
	}
} catch {
	Write-Log "error: $($_.Exception.Message)"
	exit 1
}
