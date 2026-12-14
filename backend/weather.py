"""Today's weather from Open-Meteo (free, no key)."""
import time

import requests

GEO_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
_cache: dict[str, tuple[float, dict]] = {}
TTL = 1800

CODES = [
    (0, "despejado"), (3, "parcialmente nublado"), (48, "niebla"), (57, "llovizna"), (67, "lluvia"),
    (77, "nieve"), (82, "chubascos"), (86, "chubascos de nieve"), (99, "tormenta"),
]


def describe(code: int) -> str:
    for limit, text in CODES:
        if code <= limit:
            return text
    return "variable"


def geocode(city: str) -> tuple[float, float, str]:
    r = requests.get(GEO_URL, params={"name": city, "count": 1, "language": "es"}, timeout=10)
    r.raise_for_status()
    res = (r.json().get("results") or [])
    if not res:
        raise LookupError("city not found")
    top = res[0]
    return top["latitude"], top["longitude"], top["name"]


def get_weather(lat: float | None = None, lon: float | None = None, city: str | None = None) -> dict:
    key = f"{round(lat, 2)},{round(lon, 2)}" if lat is not None and lon is not None else f"c:{(city or '').lower().strip()}"
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    name = None
    if lat is None or lon is None:
        lat, lon, name = geocode(city or "")
    r = requests.get(FORECAST_URL, params={
        "latitude": lat, "longitude": lon, "timezone": "auto", "forecast_days": 1,
        "current": "temperature_2m",
        "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code",
    }, timeout=10)
    r.raise_for_status()
    d = r.json()
    daily = d["daily"]
    out = {
        "place": name or "Tu ubicación",
        "temp_now": round(d.get("current", {}).get("temperature_2m", daily["temperature_2m_max"][0])),
        "temp_max": round(daily["temperature_2m_max"][0]),
        "temp_min": round(daily["temperature_2m_min"][0]),
        "rain_prob": int(daily["precipitation_probability_max"][0] or 0),
        "description": describe(int(daily["weather_code"][0] or 0)),
    }
    _cache[key] = (time.time(), out)
    return out


def weather_text(w: dict) -> str:
    return (f"Hoy en {w['place']}: {w['description']}, entre {w['temp_min']}°C y {w['temp_max']}°C "
            f"(ahora {w['temp_now']}°C), probabilidad de lluvia {w['rain_prob']}%.")
