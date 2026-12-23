@echo off
set "PSModulePath="
set "PI_QQBOT_MANAGED=1"
powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%USERPROFILE%\.pi\qqbot\run-qqbot.ps1" run >> "%USERPROFILE%\.pi\qqbot\gateway.log" 2>&1
