"""Long-term memory endpoints."""
from flask import Blueprint, current_app, jsonify, request

bp = Blueprint("memory", __name__, url_prefix="/api")


@bp.get("/memory")
def list_memories():
    store = current_app.config["MEMORY_STORE"]
    return jsonify({"memories": store.list_memories()})


@bp.post("/memory")
def add_memory():
    payload = request.get_json(silent=True) or {}
    text = str(payload.get("content", "")).strip()
    if not text:
        return jsonify({"error": "Memory text is empty."}), 400
    store = current_app.config["MEMORY_STORE"]
    store.add_memory(text)
    return jsonify({"ok": True}), 201


@bp.delete("/memory/<int:memory_id>")
def delete_memory(memory_id):
    store = current_app.config["MEMORY_STORE"]
    if not store.delete_memory(memory_id):
        return jsonify({"error": "Memory not found."}), 404
    return jsonify({"ok": True})
