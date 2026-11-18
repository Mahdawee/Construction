@echo off
setlocal
cd /d "%~dp0.."
if not exist "node_modules\tsx\package.json" (
  echo Run npm ci in construction-next first. See docs\license.md.
  pause
  exit /b 1
)
call npm run license:manager
if errorlevel 1 pause
