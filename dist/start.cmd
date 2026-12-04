@echo off
rem Shannon as a server. Open the URL it prints.
cd /d "%~dp0"
set SHANNON_APP_ROOT=%~dp0
node server.js
