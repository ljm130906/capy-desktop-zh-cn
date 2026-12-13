@echo off
cd /d "%~dp0"
rem PowerShell 5.1 overlaps lines on code page 65001; use ANSI code page
chcp 936 >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" %*
echo.
pause
