@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Instala Node.js 20 ou superior e tenta novamente.
  pause
  exit /b 1
)
echo.
echo RetroFoot '98 V13 Multiplayer - Servidor local
echo Abre no navegador: http://localhost:3210
echo Para terminar, carrega Ctrl+C nesta janela.
echo.
set HOST=127.0.0.1
set PORT=3210
rem Velocidade do jogo 2D: 3 = cerca de 2,5 minutos por jogo. 2 = mais lento, 4 = mais rapido.
if "%MATCH_SPEED%"=="" set MATCH_SPEED=3
node server\index.js
pause
