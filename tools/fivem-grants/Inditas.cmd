@echo off
chcp 65001 >nul
node "%~dp0grants.cjs" "https://join.see-rpg.com"
pause
