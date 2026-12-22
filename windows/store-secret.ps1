#requires -Version 5.1
# Store the QQ Bot AppSecret DPAPI-encrypted for the current Windows user.
# run-qqbot.ps1 reads it back into QQBOT_SECRET when the env var is not set.
param(
  [string]$SecretFile = (Join-Path $env:USERPROFILE ".pi\qqbot\appsecret.dpapi")
)
$ErrorActionPreference = "Stop"

$sec = Read-Host "QQ Bot AppSecret (input hidden)" -AsSecureString
if (-not $sec -or $sec.Length -eq 0) { throw "Empty secret; nothing written." }
$dir = Split-Path -Parent $SecretFile
New-Item -ItemType Directory -Force -Path $dir | Out-Null
ConvertFrom-SecureString -SecureString $sec | Set-Content -Path $SecretFile -Encoding ASCII
icacls $SecretFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
Write-Host "Stored DPAPI-protected secret at $SecretFile (readable only by $env:USERNAME)." -ForegroundColor Green
