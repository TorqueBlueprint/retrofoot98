@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Instala Node.js 20 ou superior e tenta novamente.
  pause
  exit /b 1
)
echo.
echo RetroFoot '98 V14 - Um jogador e online
echo O navegador abre sozinho. Se nao abrir, usa o endereco que aparece abaixo.
echo Para terminar, carrega Ctrl+C nesta janela.
echo.
set HOST=127.0.0.1
set PORT=3210
rem A velocidade dos jogos escolhe-se em cada mundo (Opcoes). Para a forcar, define MATCH_SPEED antes de iniciar.
set OPEN_BROWSER=1
node server\index.js
pause
