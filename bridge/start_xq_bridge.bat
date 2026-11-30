@echo off
title XQ Bridge (127.0.0.1:8765)
echo ========================================================
echo   XQ Direct DDE + TWSE MIS Local Bridge (127.0.0.1:8765)
echo ========================================================
echo.
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*xq_bridge.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
  "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" "%~dp0xq_bridge.py"
) else (
  python "%~dp0xq_bridge.py"
)
pause
