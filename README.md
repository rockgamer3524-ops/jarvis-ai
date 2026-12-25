# J.A.R.V.I.S AI – KOYEL

A personal AI assistant with a futuristic blue HUD dashboard, a 3D character (KOYEL),
Bengali / Hindi / English voice, text chat, long-term memory and quick actions.
Works in Android Chrome and Windows browsers, and can be installed as a PWA.

## Project structure

```
jarvis-ai/
├── backend/         Flask API, Gemini client, SQLite memory, weather, tests
├── frontend/        HUD dashboard (HTML/CSS/JS, Three.js character, PWA files)
├── render.yaml      Render deployment blueprint
├── run_windows.bat  Windows launcher
└── run_local.sh     Linux / macOS / Termux launcher
```

## 1. Get a free Gemini API key

Create a key at https://aistudio.google.com/app/apikey

## 2. Configure

Copy `backend/.env.example` to `backend/.env` and set `GEMINI_API_KEY`.
The key is read only on the server and is never sent to the browser.
Never commit `.env` (it is listed in `.gitignore`).

## 3. Run locally

Windows: double-click `run_windows.bat`, or run:

    cd backend
    python -m pip install -r requirements.txt
    python app.py

Then open http://127.0.0.1:5000 in Chrome or Edge.

Android (Termux or a Linux shell): `./run_local.sh`, then open the printed address in Chrome.
To use it from your phone on the same Wi-Fi, open `http://<your-PC-IP>:5000`.

## 4. Run the tests

    cd backend
    python -m unittest discover -s tests -v

The tests use mocks, so they need no internet and no API key.

## 5. Deploy on Render (free tier)

1. Push this folder to a GitHub repository.
2. On render.com choose **New + → Blueprint** and select the repository.
3. When prompted, set `GEMINI_API_KEY`, then deploy.
4. Open the Render URL on your phone and choose **Add to Home screen** (or use the install button).

Render's free tier sleeps after inactivity, so the first request can take about 30 seconds.
The free database lives in `/tmp`, so memory resets when the service restarts.
For permanent memory, attach a persistent disk or use a hosted database.

## Voice notes

- Speech recognition and speech synthesis use the browser's built-in Web Speech API (free).
- Bengali voice availability depends on the device. On Android, install Google Text-to-Speech
  and its Bengali voice data. On Windows, install a Bengali speech pack if one is offered.
- The "Hey JARVIS" wake word keeps the microphone listening while enabled. Browsers may stop
  listening after silence; it restarts automatically while the toggle is on.
- Microphone access requires HTTPS or `localhost`. Render provides HTTPS.

## Limits

- A browser cannot open installed Android apps directly, so the app opens their web versions.
- Battery, RAM and storage values are shown only when the browser exposes them.
- Gemini free-tier limits and model names can change. Update `GEMINI_MODEL` if needed.
- KOYEL is a stylised 3D character built from primitives, not a photorealistic model.
