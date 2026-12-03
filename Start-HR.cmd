@echo off
setlocal
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.12 or newer, then reopen this launcher.
  pause
  exit /b 1
)
node "%~dp0start-hr.cjs"
if errorlevel 1 (
  pause
  exit /b 1
)
