"""Client for the Google Gemini (Generative Language) REST API.

The API key is sent in the `x-goog-api-key` header from the server only.
All failures are converted into GeminiError with a message that is safe
to show to the user.
"""
import requests

from config import Config

API_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

SYSTEM_PROMPT = (
    "You are KOYEL, the voice of J.A.R.V.I.S, a personal AI assistant. "
    "Reply in the same language the user uses (Bengali, Hindi or English). "
    "Keep answers short and clear: usually 1 to 3 sentences, unless the user "
    "asks for detail. Be warm, calm and a little witty, but never invent facts "
    "about the user. If you are unsure, say so. Plain text only, no markdown."
)


class GeminiError(Exception):
    """Raised when the Gemini API cannot produce an answer."""

    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def _build_contents(history, user_message, memories):
    contents = []
    if memories:
        memory_text = "Things the user asked you to remember:\n" + "\n".join(
            f"- {m}" for m in memories
        )
        contents.append({"role": "user", "parts": [{"text": memory_text}]})
        contents.append({"role": "model", "parts": [{"text": "Understood."}]})
    for item in history:
        role = "model" if item["role"] == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": item["content"]}]})
    contents.append({"role": "user", "parts": [{"text": user_message}]})
    return contents


def generate_reply(user_message, history=None, memories=None, api_key=None, model=None):
    """Return the assistant's reply text. Raises GeminiError on failure."""
    api_key = api_key if api_key is not None else Config.GEMINI_API_KEY
    model = model or Config.GEMINI_MODEL
    if not api_key:
        raise GeminiError(
            "Gemini API key is not configured on the server. Add GEMINI_API_KEY to backend/.env.",
            status=503,
        )

    payload = {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": _build_contents(history or [], user_message, memories or []),
        "generationConfig": {"temperature": 0.7, "maxOutputTokens": 400},
    }

    try:
        response = requests.post(
            API_URL.format(model=model),
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
            json=payload,
            timeout=Config.GEMINI_TIMEOUT,
        )
    except requests.Timeout as exc:
        raise GeminiError("AI service timed out. Please try again.", status=504) from exc
    except requests.RequestException as exc:
        raise GeminiError("Could not reach the AI service. Check the internet connection.", status=502) from exc

    if response.status_code == 429:
        raise GeminiError("Free AI quota reached for now. Please wait a little and try again.", status=429)
    if response.status_code in (400, 404):
        detail = _error_detail(response)
        raise GeminiError(f"AI request was rejected (model '{model}'). {detail}", status=502)
    if response.status_code in (401, 403):
        raise GeminiError("The Gemini API key is invalid or not allowed. Check GEMINI_API_KEY.", status=503)
    if response.status_code >= 500:
        raise GeminiError("The AI service is having problems right now. Please try again.", status=502)
    if response.status_code != 200:
        raise GeminiError(f"Unexpected AI service response ({response.status_code}).", status=502)

    try:
        data = response.json()
        parts = data["candidates"][0]["content"]["parts"]
        text = "".join(part.get("text", "") for part in parts).strip()
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        # Usually a safety block: no candidates returned.
        raise GeminiError("I could not answer that. Please try rephrasing.", status=422) from exc

    if not text:
        raise GeminiError("I could not answer that. Please try rephrasing.", status=422)
    return text


def _error_detail(response):
    try:
        return response.json().get("error", {}).get("message", "")[:200]
    except ValueError:
        return ""
