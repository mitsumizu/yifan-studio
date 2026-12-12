@echo off
chcp 65001 >nul
title Stop Translation Standards Studio

powershell -NoProfile -Command ^
  "$pidFile = 'F:\TranslationStandardsStudio\runtime\server.pid'; if (-not (Test-Path $pidFile)) { Write-Host 'No running Translation Standards Studio service was found.' -ForegroundColor Yellow; exit 0 }; $serverPid = 0; [void][int]::TryParse((Get-Content $pidFile -Raw).Trim(), [ref]$serverPid); $proc = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $serverPid) -ErrorAction SilentlyContinue; if ($proc -and $proc.CommandLine -like '*server.js*') { Stop-Process -Id $serverPid -Force -ErrorAction SilentlyContinue; Remove-Item $pidFile -Force -ErrorAction SilentlyContinue; Write-Host 'Translation Standards Studio stopped.' -ForegroundColor Green } else { Remove-Item $pidFile -Force -ErrorAction SilentlyContinue; Write-Host 'No running Translation Standards Studio service was found.' -ForegroundColor Yellow }"

echo.
