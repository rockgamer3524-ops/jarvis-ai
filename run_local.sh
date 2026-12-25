#!/usr/bin/env bash
# Start J.A.R.V.I.S AI on Linux / macOS / Termux. Usage: ./run_local.sh
set -e
cd "$(dirname "$0")/backend"
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created backend/.env - add your GEMINI_API_KEY, then run again."
  exit 0
fi
python3 -m pip install -r requirements.txt
python3 app.py
