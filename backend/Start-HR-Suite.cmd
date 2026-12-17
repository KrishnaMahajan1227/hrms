@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22.13 or later, then try again. & goto failed)
if not exist "..\frontend\dist\index.html" (
 echo Keep backend and frontend next to each other. The file frontend\dist\index.html is required.
 goto failed
)
if not exist "node_modules\express\package.json" (
 call npm ci --omit=dev --no-audit --no-fund
 if errorlevel 1 goto failed
)
call npm run configure
if errorlevel 1 goto failed
call npm run start:production
if errorlevel 1 goto failed
exit /b 0
:failed
echo Check README.md for setup steps.
pause
exit /b 1
