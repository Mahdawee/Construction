@echo off
setlocal
rem Prefer the standalone WPF app; the browser desk remains only as a legacy fallback.
set "BONYAAD_ROOT=%~dp0.."
set "BONYAAD_WPF=%BONYAAD_ROOT%\tools\license-wpf\dist\Bonyaad-License-Manager.exe"
if exist "%BONYAAD_WPF%" (
  start "" "%BONYAAD_WPF%"
  exit /b 0
)
echo WPF build not found. Build tools\license-wpf or download Bonyaad-License-Manager.exe.
echo Starting the legacy browser desk instead; see docs\license.md.
cd /d "%BONYAAD_ROOT%"
if not exist "node_modules\tsx\package.json" (
  echo First run "npm ci" in this folder, then start this tool again.
  pause
  exit /b 1
)
call npx tsx tools\license\start.ts %*
if errorlevel 1 pause
