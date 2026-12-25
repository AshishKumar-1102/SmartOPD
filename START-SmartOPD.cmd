@echo off
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 LTS, then reopen this file.
  pause
  exit /b 1
)
set PORT=5000
node server.mjs --open
if errorlevel 1 pause
