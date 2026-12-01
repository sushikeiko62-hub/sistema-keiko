@echo off
REM ------------------------------------------------------------
REM SUSHI KEIKO - Inicio en Windows sin usar scripts npm.ps1.
REM Este archivo no cambia la politica de seguridad de Windows.
REM ------------------------------------------------------------
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo No se encontro Node.js. Instalalo, reinicia VS Code e intenta de nuevo.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Instalando las dependencias del prototipo...
  call npm.cmd install
  if errorlevel 1 (
    echo No se pudieron instalar las dependencias.
    pause
    exit /b 1
  )
)
echo Abriendo SUSHI KEIKO en modo local...
echo Abre en tu navegador la direccion http://localhost:5173
call npm.cmd run dev
pause
