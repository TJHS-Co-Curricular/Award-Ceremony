@echo off
rem NDI output without OBS: one Tractus HtmlToNdi per screen
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-ndi.ps1" %*
if errorlevel 1 pause
