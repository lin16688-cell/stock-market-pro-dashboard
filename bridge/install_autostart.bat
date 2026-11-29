@echo off
chcp 65001 >nul
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "TARGET_VBS=%~dp0start_xq_bridge_bg.vbs"
set "LINK_PATH=%STARTUP_DIR%\XQ_Stock_Bridge.lnk"

powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%LINK_PATH%'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"%TARGET_VBS%\"'; $s.WorkingDirectory = '%~dp0'; $s.Description = 'XQ Direct DDE Bridge (Background)'; $s.Save()"
echo 已建立開機自動背景啟動捷徑：
echo %LINK_PATH%
echo.
echo 正在立即背景啟動 XQ Bridge...
wscript.exe "%TARGET_VBS%"
echo 完成！以後開機將自動於背景執行（無黑窗）。
pause
