@echo off
setlocal
cd /d "%~dp0"
where npm >nul 2>nul || (echo Node.js is required: https://nodejs.org/ & pause & exit /b 1)
where python >nul 2>nul || (echo Python is required: https://www.python.org/downloads/ & pause & exit /b 1)
python -B backend\export_web.py || (pause & exit /b 1)
pushd frontend
if not exist node_modules call npm install --no-fund --no-audit || (popd & pause & exit /b 1)
call npm run build:web || (popd & pause & exit /b 1)
popd
echo Done. Upload the "web" folder to a web host.
if not defined TIMEPIECE_NO_BROWSER explorer "%~dp0web"
