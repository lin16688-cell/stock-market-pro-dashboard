@echo off
chcp 65001 >nul
echo ========================================================
echo   XQ 全球贏家 Direct DDE + TWSE MIS 本機即時橋接伺服器
echo ========================================================
echo.
echo [提示] 若 XQ 全球贏家以系統管理員執行，請對此檔按右鍵 -> 以系統管理員身分執行。
echo [端點] http://127.0.0.1:8765
echo.
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*xq_bridge.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
python "%~dp0xq_bridge.py"
if errorlevel 1 (
  echo.
  echo [備援] 嘗試使用 Python 3.12 路徑啟動...
  "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" "%~dp0xq_bridge.py"
)
pause
