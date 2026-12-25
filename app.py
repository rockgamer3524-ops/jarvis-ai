"""J.A.R.V.I.S AI backend.

Run locally:   python app.py
Production:    gunicorn app:app   (see render.yaml / README)

The Flask app also serves the frontend from ../frontend, so the browser and
the API share one origin. Flask-CORS is applied when installed, so the API
can also be called from other origins if you set CORS_ORIGINS.
"""
import os
from pathlib import Path

from flask import Flask, jsonify, send_from_directory

from config import Config
from routes.actions import bp as actions_bp
from routes.chat import bp as chat_bp
from routes.memory import bp as memory_bp
from services.memory_store import MemoryStore

FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"


def _apply_cors(app):
    try:
        from flask_cors import CORS
    except ImportError:
        # Minimal fallback so the app still works without Flask-CORS installed.
        @app.after_request
        def _cors_headers(response):
            response.headers["Access-Control-Allow-Origin"] = Config.CORS_ORIGINS
            response.headers["Access-Control-Allow-Headers"] = "Content-Type"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
            return response
        return
    CORS(app, resources={r"/api/*": {"origins": Config.CORS_ORIGINS}})


def create_app(config_overrides=None):
    app = Flask(__name__, static_folder=None)
    app.config["GEMINI_API_KEY"] = Config.GEMINI_API_KEY
    app.config["GEMINI_MODEL"] = Config.GEMINI_MODEL
    app.config["HISTORY_LIMIT"] = Config.HISTORY_LIMIT
    app.config["MEMORY_STORE"] = MemoryStore(Config.DATABASE_PATH)
    if config_overrides:
        app.config.update(config_overrides)
        if "MEMORY_STORE" in config_overrides:
            app.config["MEMORY_STORE"] = config_overrides["MEMORY_STORE"]

    _apply_cors(app)

    app.register_blueprint(chat_bp)
    app.register_blueprint(memory_bp)
    app.register_blueprint(actions_bp)

    @app.get("/")
    def index():
        return send_from_directory(FRONTEND_DIR, "index.html")

    @app.get("/<path:filename>")
    def frontend_files(filename):
        if filename.startswith("api/"):
            return jsonify({"error": "Not found."}), 404
        return send_from_directory(FRONTEND_DIR, filename)

    @app.errorhandler(404)
    def not_found(_):
        return jsonify({"error": "Not found."}), 404

    @app.errorhandler(500)
    def server_error(_):
        return jsonify({"error": "Something went wrong on the server."}), 500

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", Config.PORT))
    app.run(host="0.0.0.0", port=port, debug=False, threaded=True)
