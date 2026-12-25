"""Utility endpoints: time, weather and health check."""
from flask import Blueprint, current_app, jsonify, request

from services.actions import WeatherError, current_time_info, get_weather

bp = Blueprint("actions", __name__, url_prefix="/api")


@bp.get("/health")
def health():
    return jsonify({
        "status": "ok",
        "ai_configured": bool(current_app.config["GEMINI_API_KEY"]),
        "model": current_app.config["GEMINI_MODEL"],
    })


@bp.get("/time")
def time_info():
    return jsonify(current_time_info())


@bp.get("/weather")
def weather():
    try:
        lat = float(request.args["lat"]) if "lat" in request.args else None
        lon = float(request.args["lon"]) if "lon" in request.args else None
    except ValueError:
        return jsonify({"error": "lat and lon must be numbers."}), 400
    try:
        return jsonify(get_weather(lat=lat, lon=lon, city=request.args.get("city")))
    except WeatherError as exc:
        return jsonify({"error": str(exc)}), 503
