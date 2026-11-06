@echo off
title Vizzion Centro de Comando
echo ========================================================
echo   VIZZION CENTRO DE COMANDO - INICIANDO APLICATIVO
echo ========================================================
echo.
echo 1. Abrindo seu navegador em http://localhost:3000 ...
timeout /t 2 >nul
start "" "http://localhost:3000"

echo 2. Iniciando servidor Node.js/Vite...
echo.
npm run dev

pause
