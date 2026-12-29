@echo off
rem BEAT STEREON judge game server (port 8090). Start the exhibition system first.
cd /d "%~dp0"
start "BEAT STEREON game server" /min node game_server.mjs
timeout /t 2 /nobreak >nul
start "" http://localhost:8090/booth
start "" http://localhost:8080/#/digital
