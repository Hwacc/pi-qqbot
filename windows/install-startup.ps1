#requires -Version 5.1
param(
	[string]$InstallDir = (Join-Path $env:USERPROFILE ".pi\qqbot")
)
$ErrorActionPreference = "Stop"

$sourceDir = $PSScriptRoot
$startupDir = [Environment]::GetFolderPath("Startup")
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

foreach ($name in "run-qqbot.ps1", "start-gateway.cmd", "restart-gateway.ps1") {
	Copy-Item -LiteralPath (Join-Path $sourceDir $name) -Destination (Join-Path $InstallDir $name) -Force
}

$extSource = Join-Path (Split-Path -Parent $sourceDir) "extensions"
if (Test-Path -LiteralPath $extSource) {
	$extDest = Join-Path $InstallDir "extensions"
	New-Item -ItemType Directory -Force -Path $extDest | Out-Null
	Copy-Item -Path (Join-Path $extSource "*.ts") -Destination $extDest -Force
}

$configPath = Join-Path $InstallDir "pi-qqbot.json"
if (-not (Test-Path -LiteralPath $configPath)) {
	Copy-Item -LiteralPath (Join-Path $sourceDir "pi-qqbot.example.windows.json") -Destination $configPath
	Write-Host "Created $configPath; fill in appId, allow/owner openid and extensions before starting."
}

$startupVbs = Join-Path $startupDir "pi-qqbot-gateway.vbs"
Copy-Item -LiteralPath (Join-Path $sourceDir "pi-qqbot-gateway.vbs") -Destination $startupVbs -Force
Write-Host "Installed $InstallDir\run-qqbot.ps1, $InstallDir\start-gateway.cmd and $startupVbs"
Write-Host "Store the AppSecret with windows\store-secret.ps1, then start now: wscript.exe `"$startupVbs`""
