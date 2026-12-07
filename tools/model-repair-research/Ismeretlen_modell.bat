@echo off
setlocal
chcp 65001 >nul
title Ismeretlen modell ellenorzese
"C:\Python314\python.exe" "%~dp0inspect_model.py" %*
set "MODEL_CHECK_RESULT=%errorlevel%"
echo.
pause
exit /b %MODEL_CHECK_RESULT%
