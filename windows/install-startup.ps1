#requires -Version 5.1
param(
	[string]$InstallDir = (Join-Path $env:USERPROFILE ".pi\qqbot")
)
$ErrorActionPreference = "Stop"

$sourceDir = $PSScriptRoot
$startupDir = [Environment]::GetFolderPath("Startup")
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

if (-not (Get-Command pi-qqbot -ErrorAction SilentlyContinue)) {
	Write-Warning "pi-qqbot is not in PATH; the Startup launcher will fail until it is on the logon PATH or PI_QQBOT_BIN is set."
}

foreach ($name in "run-qqbot.ps1", "start-gateway.cmd", "restart-gateway.ps1") {
	Copy-Item -LiteralPath (Join-Path $sourceDir $name) -Destination (Join-Path $InstallDir $name) -Force
}

$extDest = Join-Path $InstallDir "extensions"
$extSource = Join-Path (Split-Path -Parent $sourceDir) "extensions"
if (Test-Path -LiteralPath $extSource) {
	New-Item -ItemType Directory -Force -Path $extDest | Out-Null
	Copy-Item -Path (Join-Path $extSource "*.ts") -Destination $extDest -Force
}

$configPath = Join-Path $InstallDir "pi-qqbot.json"
if (-not (Test-Path -LiteralPath $configPath)) {
	Copy-Item -LiteralPath (Join-Path $sourceDir "pi-qqbot.example.windows.json") -Destination $configPath
	Write-Host "Created $configPath; fill in appId, allow/owner openid and extensions before starting."
}

if (Test-Path -LiteralPath $extDest) {
	$node = Get-Command node -ErrorAction SilentlyContinue
	if ($node) {
		& $node.Source (Join-Path $sourceDir "register-extensions.cjs") $configPath $extDest $env:USERPROFILE
		if ($LASTEXITCODE -ne 0) { Write-Warning "register-extensions.js failed (exit $LASTEXITCODE); add extension paths to $configPath manually." }
	} else {
		Write-Warning "node not found; add $extDest\*.ts to extensions in $configPath manually."
	}
}

$startupVbs = Join-Path $startupDir "pi-qqbot-gateway.vbs"
Copy-Item -LiteralPath (Join-Path $sourceDir "pi-qqbot-gateway.vbs") -Destination $startupVbs -Force
Write-Host "Installed $InstallDir\run-qqbot.ps1, $InstallDir\start-gateway.cmd, $InstallDir\restart-gateway.ps1 and $startupVbs"
Write-Host "Store the AppSecret with windows\store-secret.ps1, then start now: wscript.exe `"$startupVbs`""
Write-Host "If the gateway is already running, apply config/extension changes with: powershell -ExecutionPolicy Bypass -File `"$InstallDir\restart-gateway.ps1`""
