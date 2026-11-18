@echo off
setlocal
cd /d "%~dp0.."
if not exist "node_modules\tsx\package.json" (
  echo Run npm ci in construction-next first. See docs\maintenance.md.
  pause
  exit /b 1
)
call npm run data:tool
if errorlevel 1 pause
