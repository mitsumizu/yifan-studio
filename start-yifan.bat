@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Translation Standards Studio

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js 20 or newer is required.
  echo Install it from https://nodejs.org/ and run this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\@anthropic-ai\sdk" (
  echo.
  echo First run: installing dependencies...
  call npm install
  if errorlevel 1 (
    echo.
    echo Dependency installation failed. Check your network and try again.
    pause
    exit /b 1
  )
)

node server.js
if errorlevel 1 (
  echo.
  echo The local service exited with an error. See the message above.
  pause
)
