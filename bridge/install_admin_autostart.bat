@echo off
title Install XQ Bridge High-Privilege AutoStart
echo ============================================================
echo   Register Windows Task Scheduler (Run as Highest Privilege)
echo ============================================================
echo.
set "PYW=%LOCALAPPDATA%\Programs\Python\Python312\pythonw.exe"
set "SCRIPT=%~dp0xq_bridge.py"
schtasks /Create /TN "XQ_Stock_Bridge" /TR "\"%PYW%\" \"%SCRIPT%\"" /SC ONLOGON /RL HIGHEST /F
if errorlevel 1 (
  echo.
  echo [ERROR] Please right-click this file and select "Run as administrator".
) else (
  echo.
  echo [OK] Installed! Starting XQ Bridge now...
  schtasks /Run /TN "XQ_Stock_Bridge"
)
pause
