#requires -Version 5.1
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
$ErrorActionPreference = "Stop"

$config = Join-Path $env:USERPROFILE ".pi\qqbot\pi-qqbot.json"
$env:PI_QQBOT_CONFIG = $config

if (-not $env:QQBOT_SECRET) {
  # 1) DPAPI 密文文件（store-secret.ps1 生成，只有当前 Windows 用户能解密）
  $secretFile = Join-Path $env:USERPROFILE ".pi\qqbot\appsecret.dpapi"
  if (Test-Path $secretFile) {
    $enc = (Get-Content -Raw -Path $secretFile).Trim()
    $sec = ConvertTo-SecureString -String $enc
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
      $env:QQBOT_SECRET = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    } finally {
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
  } else {
    Write-Warning "QQBOT_SECRET is not set and $secretFile is missing. Run windows\store-secret.ps1 or set the environment variable; do not commit secrets."
  }
}

if ($Arguments.Count -gt 0) {
  & pi-qqbot @Arguments
} else {
  & pi-qqbot run
}
