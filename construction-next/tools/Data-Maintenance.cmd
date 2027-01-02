@echo off
setlocal
rem Sibling of the data-maintenance folder; run from anywhere (double-click is fine).
cd /d "%~dp0.."
title Bonyaad data maintenance - keep this window open
if not exist "node_modules\tsx\package.json" (
  echo First run "npm ci" in this folder, then start this tool again.
  echo See docs\maintenance.md
  pause
  exit /b 1
)
call npx tsx tools\maintenance\start.ts %*
if errorlevel 1 pause
