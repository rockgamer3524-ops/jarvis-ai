"""Chat endpoints: send a message, read or clear history."""
import re

from flask import Blueprint, current_app, jsonify, request

from services.gemini_client import GeminiError, generate_reply

bp = Blueprint("chat", __name__, url_prefix="/api")

MAX_MESSAGE_CHARS = 2000
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

# "remember that ..." / Bengali "মনে রাখো" / Hindi "याद रखो" at the start of a message.
REMEMBER_PATTERNS = [
    re.compile(r"^\s*remember(?: that)?\s+(.+)$", re.IGNORECASE | re.DOTALL),
    re.compile(r"^\s*মনে রাখো[:,]?\s*(.+)$", re.DOTALL),
    re.compile(r"^\s*याद रखो[:,]?\s*(.+)$", re.DOTALL),
]


def _session_id(payload):
    sid = str(payload.get("session_id") or "default")
    return sid if SESSION_ID_RE.match(sid) else "default"


def _extract_memory(text):
    for pattern in REMEMBER_PATTERNS:
        match = pattern.match(text)
        if match:
            return match.group(1).strip()
    return None


@bp.post("/chat")
def chat():
    payload = request.get_json(silent=True) or {}
    message = str(payload.get("message", "")).strip()
    if not message:
        return jsonify({"error": "Message is empty."}), 400
    if len(message) > MAX_MESSAGE_CHARS:
        return jsonify({"error": f"Message is too long (max {MAX_MESSAGE_CHARS} characters)."}), 400

    store = current_app.config["MEMORY_STORE"]
    session_id = _session_id(payload)

    # Explicit memory command: save it and confirm without calling the AI.
    memory_text = _extract_memory(message)
    if memory_text:
        try:
            store.add_memory(memory_text)
        except ValueError:
            return jsonify({"error": "Nothing to remember."}), 400
        reply = f"ঠিক আছে, মনে রাখলাম: {memory_text}"
        store.add_message(session_id, "user", message)
        store.add_message(session_id, "assistant", reply)
        return jsonify({"reply": reply, "saved_memory": memory_text, "session_id": session_id})

    history = store.recent_messages(session_id, current_app.config["HISTORY_LIMIT"])
    memories = store.memory_texts()

    try:
        reply = generate_reply(
            message,
            history=history,
            memories=memories,
            api_key=current_app.config["GEMINI_API_KEY"],
            model=current_app.config["GEMINI_MODEL"],
        )
    except GeminiError as exc:
        return jsonify({"error": str(exc)}), exc.status

    store.add_message(session_id, "user", message)
    store.add_message(session_id, "assistant", reply)
    return jsonify({"reply": reply, "session_id": session_id})


@bp.get("/history")
def history():
    store = current_app.config["MEMORY_STORE"]
    session_id = _session_id({"session_id": request.args.get("session_id")})
    return jsonify({"session_id": session_id, "messages": store.recent_messages(session_id, 50)})


@bp.delete("/history")
def clear_history():
    store = current_app.config["MEMORY_STORE"]
    session_id = _session_id({"session_id": request.args.get("session_id")})
    store.clear_history(session_id)
    return jsonify({"ok": True})
