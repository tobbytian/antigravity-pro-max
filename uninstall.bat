@echo off
setlocal
chcp 65001 >nul 2>&1

echo === Antigravity Pro Max Uninstaller ===
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\uninstall.ps1" -All %*
set "EXIT_CODE=%errorlevel%"

echo.
if not "%EXIT_CODE%"=="0" (
  echo [FAILED] Uninstall exited with code %EXIT_CODE%.
) else (
  echo [DONE] Uninstall finished. Backups are saved under %%USERPROFILE%%\.gemini\anti-pro-max-backups\
)
echo.
pause
exit /b %EXIT_CODE%
