@echo off
setlocal
pushd "%~dp0" || exit /b 1
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.20 or later with npm, then try again.
  pause
  exit /b 1
)
node "start.cjs"
set "result=%errorlevel%"
popd
if not "%result%"=="0" pause
exit /b %result%
