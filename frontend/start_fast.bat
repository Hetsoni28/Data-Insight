@echo off
rem The fast version of the website: pages are prepared once instead of on first visit.
rem Run this again after changing code. While developing, use "npm run dev" instead.
cd /d "%~dp0"
echo Preparing all pages. This takes a few minutes...
call npm run build
if errorlevel 1 (
  echo The build failed, see the messages above.
  pause
  exit /b 1
)
echo Open http://localhost:3000
call npm start
