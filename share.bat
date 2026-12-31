@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set PYTHONUTF8=1
if not exist "backend\.venv\ready" (echo Run start.bat once first. & pause & exit /b 1)
if not exist "frontend\dist\index.html" (echo Run start.bat once first. & pause & exit /b 1)
backend\.venv\Scripts\python -c "import segno" 2>nul || backend\.venv\Scripts\python -m pip install -q --no-compile --disable-pip-version-check -r backend\requirements.txt || (pause & exit /b 1)
backend\.venv\Scripts\python backend\share.py %*
if not defined TIMEPIECE_NO_BROWSER pause
