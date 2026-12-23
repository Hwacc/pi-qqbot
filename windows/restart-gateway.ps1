#requires -Version 5.1
param(
	[int]$OldPid = 0,
	[int]$StartDelaySeconds = 12,
	[int]$ReadyTimeoutSeconds = 60
)

$ErrorActionPreference = 'Stop'
$root = Join-Path $env:USERPROFILE '.pi\qqbot'
$restartLog = Join-Path $root 'restart-gateway.log'
$gatewayLog = Join-Path $root 'gateway.log'
$pidFile = Join-Path $root 'state\bot.pid'
$vbs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\pi-qqbot-gateway.vbs'

function Write-Log([string]$message) {
	Add-Content -LiteralPath $restartLog -Value ('[{0}] {1}' -f (Get-Date -Format 's'), $message)
}

function Get-GatewayProcess {
	Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
		Where-Object { $_.CommandLine -match 'pi-qqbot' } |
		Select-Object -First 1
}

try {
	if ($StartDelaySeconds -gt 0) { Start-Sleep -Seconds $StartDelaySeconds }

	if ($OldPid -le 0 -and (Test-Path -LiteralPath $pidFile)) {
		$OldPid = [int](Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json).pid
	}

	if ($OldPid -gt 0) {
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

	if (-not (Test-Path -LiteralPath $vbs)) {
		Write-Log "startup vbs missing: $vbs"
		exit 1
	}

	$beforeLines = @(Get-Content -LiteralPath $gatewayLog -ErrorAction SilentlyContinue).Count

	Write-Log "starting new gateway via startup vbs"
	& wscript.exe $vbs

	$deadline = (Get-Date).AddSeconds($ReadyTimeoutSeconds)
	$newPid = 0
	$ready = $false
	while ((Get-Date) -lt $deadline) {
		Start-Sleep -Milliseconds 500
		$proc = Get-GatewayProcess
		if ($proc) { $newPid = [int]$proc.ProcessId }
		$newLines = @(Get-Content -LiteralPath $gatewayLog -ErrorAction SilentlyContinue | Select-Object -Skip $beforeLines) -match 'gateway READY'
		if ($newPid -gt 0 -and $newLines) {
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

