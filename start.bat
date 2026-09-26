@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title Construction Company System - Local Server

rem ---------------------------------------------------------------------------
rem  اجرای سیستم روی یک پورت در ویندوز (بدون نیاز به Apache)
rem  Run the system on a port - Windows
rem ---------------------------------------------------------------------------
rem   start.bat            -^> پورت 8080
rem   start.bat 9000       -^> پورت 9000
rem
rem   برای اشتراک‌گذاری با دوستان، در یک پنجرهٔ دیگر:  ngrok http 8080
rem ---------------------------------------------------------------------------

set "PORT=%~1"
if "%PORT%"=="" set "PORT=8080"

rem --- پیدا کردن php.exe ---
set "PHPBIN="
where php.exe >nul 2>&1 && set "PHPBIN=php.exe"
if not defined PHPBIN if exist "C:\xampp\php\php.exe" set "PHPBIN=C:\xampp\php\php.exe"
if not defined PHPBIN if exist "D:\xampp\php\php.exe" set "PHPBIN=D:\xampp\php\php.exe"
if not defined PHPBIN if exist "C:\wamp64\bin\php\php8.2.0\php.exe" set "PHPBIN=C:\wamp64\bin\php\php8.2.0\php.exe"
if not defined PHPBIN if exist "C:\laragon\bin\php\php.exe" set "PHPBIN=C:\laragon\bin\php\php.exe"

if not defined PHPBIN (
    echo.
    echo [خطا] فایل php.exe پیدا نشد.
    echo لطفاً XAMPP را نصب کنید یا مسیر php.exe را در همین فایل تنظیم کنید.
    echo مثال:  set "PHPBIN=C:\xampp\php\php.exe"
    echo.
    pause
    exit /b 1
)

rem --- نشانی شبکهٔ داخلی (برای موبایل و کامپیوترهای دیگر همان وای‌فای) ---
set "LANIP="
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
    if not defined LANIP set "LANIP=%%a"
)
if defined LANIP set "LANIP=%LANIP: =%"

echo ===============================================================
echo   سیستم مدیریت مالی پروژه‌های ساختمانی
echo ---------------------------------------------------------------
echo   PHP:                %PHPBIN%
echo   روی همین کامپیوتر:  http://localhost:%PORT%
if defined LANIP echo   در شبکه داخلی:      http://%LANIP%:%PORT%
echo   اشتراک با ngrok:    ngrok http %PORT%
echo ---------------------------------------------------------------
echo   یادآوری: MySQL را از XAMPP Control Panel روشن نگه دارید.
echo   توقف سرور: کلید Ctrl + C
echo ===============================================================
echo.

"%PHPBIN%" -S 0.0.0.0:%PORT% -t "%~dp0." "%~dp0router.php"

echo.
echo سرور متوقف شد.
pause
