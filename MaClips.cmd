@echo off
title MaClips
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is not on PATH. Install Node.js 20+ and try again.
  pause
  exit /b 1
)

where ffmpeg >nul 2>&1
if errorlevel 1 (
  echo FFmpeg is not on PATH. Install FFmpeg, then reopen this window.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Installing packages...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

echo Building MaClips...
call npm run build
if errorlevel 1 (
  echo Build failed.
  pause
  exit /b 1
)

set NODE_ENV=production
echo Starting MaClips...
node --use-system-ca ./node_modules/tsx/dist/cli.mjs server/index.ts --live
pause
