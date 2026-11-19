@echo off
rem Puts this Windows machine on a MisterMime bus. Double-click it, or run:
rem   install.bat <hub-url> <bus-key>     (both come from "Copy setup command" in the dashboard)
rem The work happens in install.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set CODE=%ERRORLEVEL%
if "%~1"=="" pause
exit /b %CODE%
