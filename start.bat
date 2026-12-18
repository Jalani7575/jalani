@echo off
title Cerebrox Learning Academy
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed.
  echo  Please download and install the "LTS" version from https://nodejs.org
  echo  then double-click start.bat again.
  echo.
  start "" https://nodejs.org
  pause
  exit /b 1
)

if not exist node_modules\exceljs (
  echo Installing for the first time, please wait...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo Installation failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

start "" http://localhost:3000
node server.js
pause
