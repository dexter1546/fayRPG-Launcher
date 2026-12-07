@echo off
setlocal
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
for /f "usebackq delims=" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSPATH=%%i"
if not defined VSPATH exit /b 1
call "%VSPATH%\VC\Auxiliary\Build\vcvars64.bat" >nul 2>&1
cl /nologo /utf-8 /O2 /MT /EHsc /W3 /DUNICODE /D_UNICODE /I"%~1" /Fo"%~1\bootstrap-test.obj" /Fe"%~1\bootstrap-test.exe" "%~dp0bootstrap.test.cpp" /link /SUBSYSTEM:CONSOLE || exit /b 1
cl /nologo /utf-8 /O2 /MT /EHsc /W3 /Fo"%~1\hwid-test.obj" /Fe"%~1\hwid-test.exe" "%~dp0hwid.test.cpp" /link /SUBSYSTEM:CONSOLE || exit /b 1
endlocal
