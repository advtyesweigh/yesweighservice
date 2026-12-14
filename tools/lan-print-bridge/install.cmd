@echo off
setlocal
set "DEST=%LOCALAPPDATA%\YesWeigh\PrintHelper"
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
echo Installing YesWeigh Print Helper...
if not exist "%DEST%" mkdir "%DEST%"
taskkill /F /IM YesWeighPrintHelper.exe >nul 2>&1
ping 127.0.0.1 -n 2 >nul
copy /Y "%~dp0YesWeighPrintHelper.exe" "%DEST%\YesWeighPrintHelper.exe" >nul
if errorlevel 1 goto :copyfail
copy /Y "%~dp0server.mjs" "%DEST%\server.mjs" >nul
if errorlevel 1 goto :copyfail
copy /Y "%~dp0start-hidden.vbs" "%DEST%\start-hidden.vbs" >nul
if errorlevel 1 goto :copyfail
copy /Y "%~dp0start-hidden.vbs" "%STARTUP%\YesWeighPrintHelper.vbs" >nul
if errorlevel 1 goto :copyfail
wscript.exe //B //Nologo "%DEST%\start-hidden.vbs"
ping 127.0.0.1 -n 3 >nul
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 4 http://127.0.0.1:47321/health; if ($r.StatusCode -ne 200) { exit 1 } } catch { exit 1 }"
if errorlevel 1 goto :startfail
echo.
echo YesWeigh Print Helper is installed and running.
echo It starts again each time you sign in to Windows.
echo Close this window, go back to the browser, and click Print.
echo If Chrome asks to look for devices on the local network, choose Allow.
echo.
pause
exit /b 0

:copyfail
echo Could not copy the helper files. Close any Print Helper window and run Install again.
pause
exit /b 1

:startfail
echo The helper was copied but did not respond.
echo If Windows asks whether to run YesWeighPrintHelper.exe, choose Run, then run Install again.
pause
exit /b 1
