@echo off
REM Start J.A.R.V.I.S AI on Windows. First run: creates backend\.env from the example.
cd /d "%~dp0backend"
if not exist .env (
  copy .env.example .env >nul
  echo Created backend\.env - open it and paste your GEMINI_API_KEY, then run this file again.
  pause
  exit /b
)
python -m pip install -r requirements.txt
start "" http://127.0.0.1:5000
python app.py
pause
