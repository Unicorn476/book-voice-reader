@echo off
cd /d "%~dp0"
start "" /B node desktop-server.mjs
timeout /t 1 /nobreak >nul
where chrome >nul 2>&1
if %ERRORLEVEL%==0 (
  start "" chrome --app=http://localhost:3000
) else (
  start "" msedge --app=http://localhost:3000
)
