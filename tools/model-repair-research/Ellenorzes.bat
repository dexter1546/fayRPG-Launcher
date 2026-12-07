@echo off
setlocal
title Modellparok ellenorzese
echo Ez az eszkoz elemzest vegez, nem javit modelleket.
echo A jo es rossz BIN mintaparokat hasonlitja ossze.
echo.
set "MODEL_SAMPLES=C:\Users\suhak\AppData\Local\Temp\claude\D--fay-models\bddba3e1-1a7e-4272-8e82-850f4ab07171\scratchpad"
if not "%~1"=="" set "MODEL_SAMPLES=%~1"
if not exist "%MODEL_SAMPLES%\b_*.bin" goto missing
if not exist "%MODEL_SAMPLES%\g_*.bin" goto missing
"C:\Python314\python.exe" "%~dp0probe.py" "%MODEL_SAMPLES%" --report "%~dp0report.json"
if errorlevel 1 goto failed
echo.
echo Az elemzes elkeszult. Modellt nem modositott.
echo Jelentes: "%~dp0report.json"
pause
exit /b 0
:missing
echo HIBA: Nem talalhatoak a jo es rossz BIN mintaparok itt:
echo "%MODEL_SAMPLES%"
echo A mintakat tartalmazo mappa a BAT-ra is rahuzhato.
pause
exit /b 1
:failed
echo.
echo Az elemzes hibaval leallt. Lasd a fenti hibauzenetet.
pause
exit /b 1
