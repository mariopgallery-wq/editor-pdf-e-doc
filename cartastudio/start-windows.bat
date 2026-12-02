@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 o superiore non e' installato.
  echo Installa Node.js LTS e riavvia questo file.
  pause
  exit /b 1
)
node -e "if (Number(process.versions.node.split('.')[0]) < 22) process.exit(1)"
if errorlevel 1 (
  echo Node.js 22 o superiore richiesto. Aggiorna Node.js e riprova.
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo npm non e' disponibile nel PATH.
  pause
  exit /b 1
)
if not exist node_modules\vite (
  echo Installazione dipendenze CartaStudio...
  call npm install
  if errorlevel 1 (
    echo Installazione dipendenze non riuscita.
    pause
    exit /b 1
  )
)
echo Avvio CartaStudio. Mantieni aperta questa finestra.
call npm run dev
pause
