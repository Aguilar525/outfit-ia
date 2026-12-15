# Armario AI iteration 3: weather-aware layers (weather_rules unit tests + ai._apply_* + live API flows).
import sys
import time
from pathlib import Path

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import weather_rules as wr  # noqa: E402

from tests.conftest import api_url  # noqa: E402

DEV = "test-device-0001"  # seeded: white t-shirt + black jeans, no layer
H = {"X-Device-Id": DEV}
LAYER_WORDS = wr.WARM_LAYERS + wr.LIGHT_LAYERS
STATE: dict = {}


def W(tmin, tmax, rain):
    return {"temp_min": tmin, "temp_max": tmax, "rain_prob": rain}


def poll(url, done, timeout=240, every=5):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        last = requests.get(url, headers=H, timeout=60)
        if last.status_code == 200 and done(last.json()):
            return last.json()
        time.sleep(every)
    raise AssertionError(f"timeout {url}: {last.text[:300] if last else ''}")


# --- pure rules
class TestRules:
    def test_needs_4_18(self):
        n = wr.needs(W(4, 18, 0))
        assert n["level"] == "warm" and n["wide"] and not n["rainy"]
        s = wr.layer_suggestion(n)
        assert wr.is_layer(s["name"], "warm") and "quitar" in s["why"]

    def test_needs_12_16_rain80(self):
        n = wr.needs(W(12, 16, 80))
        assert n["level"] == "light" and not n["wide"] and n["rainy"]
        s = wr.layer_suggestion(n)
        assert wr.is_waterproof(s["name"]) and wr.is_layer(s["name"], "light")

    def test_needs_20_28(self):
        n = wr.needs(W(20, 28, 0))
        assert n["level"] is None and not n["rainy"]
        assert "no necesitas" in wr.default_note(n, True)

    def test_needs_minus1_12(self):
        n = wr.needs(W(-1, 12, 10))
        assert n["level"] == "warm" and n["wide"]
        s = wr.layer_suggestion(n)
        assert s["name"] == "abrigo acolchado"

    def test_boundaries(self):
        assert wr.needs(W(8, 10, 0))["level"] == "light"
        assert wr.needs(W(15, 20, 0))["level"] is None
        assert wr.needs(W(14, 20, 49))["rainy"] is False
        assert wr.needs(W(14, 20, 50))["rainy"] is True
        assert wr.needs(None) is None

    def test_is_layer(self):
        assert wr.is_layer("Chaquetón de lana", "warm")
        assert not wr.is_layer("jersey de punto", "warm")
        assert wr.is_layer("jersey de punto", "light")
        assert not wr.is_layer("camiseta blanca", "light")


class TestApply:
    def setup_method(self):
        import ai
        self.ai = ai

    def test_outfit_replaces_shoes_with_layer(self):
        n = wr.needs(W(4, 18, 0))
        m, note = self.ai._apply_weather(n, ["camiseta casual", "vaqueros casual"],
                                         {"name": "zapatillas blancas", "why": "", "query": "zapatillas"}, None)
        assert wr.is_layer(m["name"], "warm") and m["query"]
        assert note and "4°" in note

    def test_outfit_keeps_model_layer(self):
        n = wr.needs(W(-1, 12, 0))
        m, note = self.ai._apply_weather(n, ["camiseta"], {"name": "abrigo largo camel", "why": "x", "query": "abrigo"},
                                         "Con -1°, abrigo")
        assert m["name"] == "abrigo largo camel" and note == "Con -1°, abrigo"

    def test_outfit_rain_with_layer_needs_waterproof(self):
        n = wr.needs(W(12, 16, 80))
        m, _ = self.ai._apply_weather(n, ["jersey de punto", "vaqueros"], {"name": "gorra", "why": "", "query": "gorra"}, None)
        assert wr.is_waterproof(m["name"])

    def test_outfit_rain_non_waterproof_layer_replaced(self):
        n = wr.needs(W(12, 16, 80))
        m, _ = self.ai._apply_weather(n, ["camiseta"], {"name": "sudadera gris", "why": "", "query": "sudadera"}, None)
        assert wr.is_waterproof(m["name"])

    def test_outfit_warm_day_untouched(self):
        n = wr.needs(W(20, 28, 0))
        m, note = self.ai._apply_weather(n, ["camiseta"], {"name": "gorra", "why": "", "query": "gorra"}, None)
        assert m["name"] == "gorra" and note

    def test_style_adds_capa(self):
        n = wr.needs(W(-1, 12, 0))
        pieces = [{"slot": "parte de arriba", "owned_id": None, "name": "camiseta", "query": "camiseta"},
                  {"slot": "capa", "owned_id": None, "name": "chaleco de punto fino", "query": "x"}]
        out, note = self.ai._apply_style_weather(n, pieces, {}, None)
        capas = [p for p in out if p["slot"] == "capa"]
        assert len(capas) == 1 and wr.is_layer(capas[0]["name"], "warm") and note

    def test_style_rain_shoes(self):
        n = wr.needs(W(4, 18, 80))
        pieces = [{"slot": "capa", "owned_id": None, "name": "abrigo de lana", "query": "x"},
                  {"slot": "calzado", "owned_id": None, "name": "mocasines", "query": "x"}]
        out, _ = self.ai._apply_style_weather(n, pieces, {}, None)
        shoes = [p for p in out if p["slot"] == "calzado"]
        assert len(shoes) == 1 and wr.is_waterproof(shoes[0]["name"])


# --- live API (LLM, serialized)
def _is_layer_name(s):
    return any(w in wr._norm(s) for w in LAYER_WORDS)


class TestOutfitsAPI:
    def test_outfits_weather_madrid(self):
        w = requests.get(api_url("/weather"), params={"city": "Madrid"}, timeout=30).json()
        STATE["madrid"] = w
        r = requests.post(api_url("/outfits"), headers=H, timeout=60,
                          json={"occasion": "casual", "style": "hombre", "use_weather": True, "city": "Madrid"})
        assert r.status_code == 200, r.text
        assert r.json()["weather"]["place"] == "Madrid"
        d = poll(api_url(f"/outfits/{r.json()['id']}"), lambda d: d["status"] != "pending")
        assert d["status"] == "ready", d
        assert len(d["outfits"]) >= 1
        for o in d["outfits"]:
            print("OUTFIT", o["name"], "| missing:", o["missing_piece"]["name"], "| note:", o["weather_note"])
            assert o["weather_note"]
            if wr.needs(w)["level"]:
                assert _is_layer_name(o["missing_piece"]["name"]), o["missing_piece"]
        STATE["missing"] = d["outfits"][0]["missing_piece"]

    def test_outfits_no_weather(self):
        r = requests.post(api_url("/outfits"), headers=H, timeout=60,
                          json={"occasion": "casual", "style": "hombre", "use_weather": False})
        assert r.status_code == 200 and r.json()["weather"] is None
        d = poll(api_url(f"/outfits/{r.json()['id']}"), lambda d: d["status"] != "pending")
        assert d["status"] == "ready", d
        assert all(o["weather_note"] is None for o in d["outfits"])


class TestStyleAPI:
    def test_style_weather_madrid(self):
        r = requests.post(api_url("/style-outfits"), headers=H, timeout=60,
                          json={"target": "streetwear", "gender": "hombre", "use_weather": True, "city": "Madrid"})
        assert r.status_code == 200, r.text
        assert r.json()["weather"] and r.json()["weather"]["place"] == "Madrid"
        d = poll(api_url(f"/style-outfits/{r.json()['id']}"), lambda d: d["status"] != "pending")
        assert d["status"] == "ready", d
        for o in d["outfits"]:
            print("STYLE", o["name"], [(p["slot"], p["name"]) for p in o["pieces"]], "| note:", o["weather_note"])
            assert o["weather_note"]
            assert any(p["slot"] == "capa" or _is_layer_name(p["name"]) for p in o["pieces"]), o["pieces"]


class TestLookAPI:
    def test_look_for_layer(self):
        mp = STATE.get("missing")
        if not mp:
            pytest.skip("no missing piece from outfits test")
        r = requests.post(api_url("/looks"), headers=H, timeout=60,
                          json={"name": mp["name"], "why": mp["why"], "query": mp["query"], "style": "hombre"})
        assert r.status_code == 200, r.text
        assert _is_layer_name(r.json()["piece"]["query"])
        d = poll(api_url(f"/looks/{r.json()['id']}"), lambda d: d["status"] != "pending", timeout=280, every=8)
        print("LOOK", d["status"], len(d.get("products") or []), [p.get("title") for p in (d.get("products") or [])][:5])
        assert d["status"] in ("ready", "error")
        assert d["search_links"]
        if d["status"] == "ready":
            assert d["products"], "no products"


class TestRainyAPI:
    @pytest.mark.parametrize("city", ["Bergen", "Singapur"])
    def test_outfits_rainy_city(self, city):
        w = requests.get(api_url("/weather"), params={"city": city}, timeout=30).json()
        if w.get("rain_prob", 0) < 50:
            pytest.skip(f"{city} not rainy now: {w}")
        r = requests.post(api_url("/outfits"), headers=H, timeout=60,
                          json={"occasion": "casual", "style": "hombre", "use_weather": True, "city": city})
        assert r.status_code == 200, r.text
        d = poll(api_url(f"/outfits/{r.json()['id']}"), lambda d: d["status"] != "pending")
        assert d["status"] == "ready", d
        for o in d["outfits"]:
            print(city, w["temp_min"], w["temp_max"], w["rain_prob"], "| missing:", o["missing_piece"]["name"], "| note:", o["weather_note"])
            assert o["weather_note"] and wr.is_waterproof(o["missing_piece"]["name"]), o["missing_piece"]

    def test_style_rainy_bergen(self):
        r = requests.post(api_url("/style-outfits"), headers=H, timeout=60,
                          json={"target": "minimalista", "gender": "mujer", "use_weather": True, "city": "Bergen"})
        assert r.status_code == 200, r.text
        w = r.json()["weather"]
        if w["rain_prob"] < 50:
            pytest.skip("Bergen not rainy")
        d = poll(api_url(f"/style-outfits/{r.json()['id']}"), lambda d: d["status"] != "pending")
        assert d["status"] == "ready", d
        for o in d["outfits"]:
            print("STYLE-RAIN", [(p["slot"], p["name"]) for p in o["pieces"]], "|", o["weather_note"])
            assert any(wr.is_waterproof(p["name"]) for p in o["pieces"]), o["pieces"]
            assert any(p["slot"] == "capa" or _is_layer_name(p["name"]) for p in o["pieces"])
