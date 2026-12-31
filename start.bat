@echo off
setlocal
cd /d "%~dp0"
where python >nul 2>nul || (echo Python is required: https://www.python.org/downloads/ & pause & exit /b 1)

if not exist "backend\.venv\ready" (
  echo [1/3] Installing server packages. First run only...
  python -m venv backend\.venv || (pause & exit /b 1)
  backend\.venv\Scripts\python -m pip install -q --no-compile --disable-pip-version-check -r backend\requirements.txt || (pause & exit /b 1)
  echo ok> backend\.venv\ready
)
if not exist "frontend\dist\index.html" (
  where npm >nul 2>nul || (echo Node.js is required: https://nodejs.org/ & pause & exit /b 1)
  echo [2/3] Building the screen. First run only...
  pushd frontend
  if not exist node_modules call npm install --no-fund --no-audit || (popd & pause & exit /b 1)
  call npm run build || (popd & pause & exit /b 1)
  popd
)
echo [3/3] Time Piece: http://127.0.0.1:8000   Close this window to stop.
if not defined TIMEPIECE_NO_BROWSER set "TIMEPIECE_OPEN=http://127.0.0.1:8000"
backend\.venv\Scripts\python -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000
if errorlevel 1 pause
