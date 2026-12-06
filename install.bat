@echo off
setlocal
chcp 65001 >nul 2>&1

echo === Antigravity Pro Max One-Click Installer ===
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js ^>= 22.13.0 is required but was not found in PATH.
  echo Please install Node.js LTS from https://nodejs.org/ and run install.bat again.
  echo.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\deploy.ps1" -Preset Full %*
set "EXIT_CODE=%errorlevel%"

echo.
if not "%EXIT_CODE%"=="0" (
  echo [FAILED] Installation exited with code %EXIT_CODE%.
) else (
  echo [DONE] Antigravity Pro Max is ready. Restart Antigravity if plugins were newly installed.
)
echo.
pause
exit /b %EXIT_CODE%
