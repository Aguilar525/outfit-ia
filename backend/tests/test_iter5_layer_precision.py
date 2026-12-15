# Armario AI iteration 5: is_layer excludes shoes/accessories/bottoms; live Bergen waterproof outer layer per outfit/look.
import sys
import time
from pathlib import Path

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import weather_rules as wr  # noqa: E402

from tests.conftest import api_url  # noqa: E402

H = {"X-Device-Id": "test-device-0001"}


# --- is_layer precision
@pytest.mark.parametrize("name,exp", [
    ("botas impermeables", False), ("zapatillas acolchadas", False), ("gorro impermeable", False),
    ("pantalón impermeable", False), ("chaqueta impermeable", True), ("chaleco acolchado", True), ("parka", True),
])
@pytest.mark.parametrize("level", ["warm", "light"])
def test_is_layer_precision(name, exp, level):
    assert wr.is_layer(name, level, True) is exp


# --- layer_suggestion mentions taking it off on wide very cold day (Madrid -1..12)
def test_suggestion_take_off_very_cold_wide():
    s = wr.layer_suggestion(wr.needs({"temp_min": -1, "temp_max": 12, "rain_prob": 10}))
    assert "quít" in s["why"] and "12" in s["why"]


def _poll(url, timeout=240):
    end = time.time() + timeout
    while time.time() < end:
        r = requests.get(url, headers=H, timeout=60)
        if r.status_code == 200 and r.json()["status"] != "pending":
            return r.json()
        time.sleep(5)
    raise AssertionError("timeout")


def _wp_layer(name, n):
    return wr.is_waterproof(name) and wr.is_layer(name, n["level"] or "light", n["very_cold"])


# --- live Bergen: outfits missing_piece is waterproof outer layer (no layer in wardrobe)
def test_live_outfits_bergen_waterproof_layer():
    r = requests.post(api_url("/outfits"), headers=H, timeout=60,
                      json={"occasion": "casual", "style": "hombre", "use_weather": True, "city": "Bergen"})
    assert r.status_code == 200, r.text
    w = r.json()["weather"]
    n = wr.needs(w)
    print("BERGEN", w)
    if not (n["rainy"] and n["level"]):
        pytest.skip("Bergen not cold+rainy today")
    d = _poll(api_url(f"/outfits/{r.json()['id']}"))
    assert d["status"] == "ready", d
    for o in d["outfits"]:
        mp = o["missing_piece"]
        print("OUT", mp["name"], "|", o["weather_note"])
        assert _wp_layer(mp["name"], n), mp
        assert o["weather_note"]


# --- live Bergen: each style look has a piece that is both waterproof and an outer layer
def test_live_style_bergen_waterproof_layer():
    r = requests.post(api_url("/style-outfits"), headers=H, timeout=60,
                      json={"target": "minimalista", "gender": "mujer", "use_weather": True, "city": "Bergen"})
    assert r.status_code == 200, r.text
    w = r.json()["weather"]
    n = wr.needs(w)
    if not (n["rainy"] and n["level"]):
        pytest.skip("Bergen not cold+rainy today")
    d = _poll(api_url(f"/style-outfits/{r.json()['id']}"))
    assert d["status"] == "ready", d
    for o in d["outfits"]:
        print("STYLE", [(p["slot"], p["name"]) for p in o["pieces"]], "|", o["weather_note"])
        assert any(_wp_layer(p["name"], n) for p in o["pieces"]), o["pieces"]
        assert o["weather_note"]
