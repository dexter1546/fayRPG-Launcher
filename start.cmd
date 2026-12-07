@echo off
rem fayRPG Launcher inditasa fejlesztoi modban (npm nelkul, igy a PowerShell script-tiltasa sem zavar).
cd /d "%~dp0"
node scripts\dev.js %*
