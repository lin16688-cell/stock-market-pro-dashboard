@echo off
chcp 65001 >nul
echo ========================================================
echo   XQ 全球贏家 Direct DDE + TWSE MIS 本機即時橋接伺服器
echo ========================================================
echo.
echo [提示] 請先開啟「XQ 全球贏家」並以一般使用者身分登入（勿以系統管理員啟動）。
echo [端點] http://127.0.0.1:8765
echo.
python "%~dp0xq_bridge.py"
if errorlevel 1 (
  echo.
  echo [備援] 嘗試使用 Python 3.12 路徑啟動...
  "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" "%~dp0xq_bridge.py"
)
pause
