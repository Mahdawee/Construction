@echo off
setlocal
rem Sibling of the license tool folder; run from anywhere (double-click is fine).
cd /d "%~dp0.."
title Bonyaad licence manager - keep this window open
if not exist "node_modules\tsx\package.json" (
  echo First run "npm ci" in this folder, then start this tool again.
  echo See docs\license.md
  pause
  exit /b 1
)
call npx tsx tools\license\start.ts %*
if errorlevel 1 pause
