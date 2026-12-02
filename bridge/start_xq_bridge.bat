@echo off
title XQ Bridge (127.0.0.1:8765)
echo ========================================================
echo   XQ Direct DDE + TWSE MIS Local Bridge (127.0.0.1:8765)
echo ========================================================
echo.
schtasks /Query /TN "\XQ_Stock_Bridge" >nul 2>&1
if %errorlevel%==0 (
  echo 正在透過系統排程 \XQ_Stock_Bridge 背景靜默啟動中...
  schtasks /Run /TN "\XQ_Stock_Bridge"
  timeout /t 2 >nul
  goto :eof
)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*xq_bridge.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
if exist "%LOCALAPPDATA%\Programs\Python\Python312\pythonw.exe" (
  start "" "%LOCALAPPDATA%\Programs\Python\Python312\pythonw.exe" "%~dp0xq_bridge.py"
) else (
  python "%~dp0xq_bridge.py"
)
