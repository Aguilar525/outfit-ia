# Armario AI iteration 4: retest of iter3 minor fixes (note on override, is_layer precision, single_piece, canon_slot, live Bergen).
import sys
import time
from pathlib import Path

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import weather_rules as wr  # noqa: E402
import ai  # noqa: E402

from tests.conftest import api_url  # noqa: E402

DEV = "test-device-0001"
H = {"X-Device-Id": DEV}


def W(tmin, tmax, rain):
    return {"temp_min": tmin, "temp_max": tmax, "rain_prob": rain}


# --- 1. note equals rule reason on override
class TestNoteOnOverride:
    def test_outfit_override_uses_rule_why(self):
        n = wr.needs(W(4, 18, 0))
        m, note = ai._apply_weather(n, ["camiseta casual", "vaqueros casual"],
                                    {"name": "zapatillas blancas", "why": "x", "query": "zapatillas"},
                                    "Con 4°, las zapatillas blancas van genial")
        assert m["name"] == wr.layer_suggestion(n)["name"]
        assert note == m["why"] == wr.layer_suggestion(n)["why"]
        assert "zapatillas" not in note

    def test_outfit_rain_override_shoes(self):
        n = wr.needs(W(7, 9, 100))
        m, note = ai._apply_weather(n, ["camiseta", "abrigo de lana"],
                                    {"name": "bufanda", "why": "x", "query": "bufanda"}, "Bufanda para el frío")
        assert wr.is_waterproof(m["name"]) and note == m["why"]

    def test_outfit_rain_non_waterproof_missing_layer(self):
        n = wr.needs(W(7, 9, 100))
        m, note = ai._apply_weather(n, ["camiseta"], {"name": "abrigo de lana", "why": "x", "query": "abrigo"},
                                    "El abrigo de lana te abriga")
        assert wr.is_waterproof(m["name"]) and note == m["why"] and "lana" not in note

    def test_outfit_no_override_keeps_model_note(self):
        n = wr.needs(W(-1, 5, 0))
        m, note = ai._apply_weather(n, ["camiseta"], {"name": "abrigo largo", "why": "x", "query": "abrigo"}, "Con -1°, abrigo")
        assert m["name"] == "abrigo largo" and note == "Con -1°, abrigo"

    def test_style_override_uses_rule_why(self):
        n = wr.needs(W(4, 18, 0))
        pieces = [{"slot": "parte de arriba", "owned_id": None, "name": "camiseta blanca", "query": "x"},
                  {"slot": "calzado", "owned_id": None, "name": "zapatillas", "query": "x"}]
        out, note = ai._apply_style_weather(n, pieces, {}, "Las zapatillas lo hacen cómodo")
        assert note == wr.layer_suggestion(n)["why"]

    def test_style_rain_override_uses_shoes_why(self):
        n = wr.needs(W(7, 9, 100))
        pieces = [{"slot": "capa", "owned_id": None, "name": "abrigo de lana", "query": "x"},
                  {"slot": "zapatos", "owned_id": None, "name": "mocasines", "query": "x"}]
        out, note = ai._apply_style_weather(n, pieces, {}, "Mocasines elegantes")
        assert note == wr.waterproof_shoes(n)["why"]
        shoes = [p for p in out if ai.canon_slot(p["slot"]) == "calzado"]
        assert len(shoes) == 1 and wr.is_waterproof(shoes[0]["name"])


# --- 2. is_layer precision
class TestIsLayer:
    @pytest.mark.parametrize("t", ["camiseta de punto", "polo de punto", "camisa polar", "Camiseta de punto gris"])
    def test_not_layers(self, t):
        assert not wr.is_layer(t, "light") and not wr.is_layer(t, "warm")

    def test_chaleco_acolchado_warm(self):
        assert wr.is_layer("chaleco acolchado", "warm") and wr.is_layer("chaleco acolchado negro", "warm", True)

    def test_vaquera_very_cold(self):
        assert not wr.is_layer("chaqueta vaquera", "warm", very_cold=True)
        assert wr.is_layer("chaqueta vaquera", "warm", very_cold=False)
        for lined in ["chaqueta vaquera con forro", "chaqueta vaquera de borrego", "cazadora vaquera sherpa"]:
            assert wr.is_layer(lined, "warm", very_cold=True), lined

    # BUG (iter4): adjectives 'impermeable'/'acolchad' make shoes/accessories count as outer layers
    @pytest.mark.parametrize("t", ["botas impermeables negras", "zapatillas impermeables", "gorro impermeable",
                                   "zapatillas acolchadas"])
    def test_footwear_accessories_not_layers(self, t):
        assert not wr.is_layer(t, "warm") and not wr.is_layer(t, "light")

    def test_rain_no_layer_replaces_waterproof_boots(self):
        n = wr.needs(W(7, 9, 100))
        m, note = ai._apply_weather(n, ["camiseta minimalista", "vaqueros casual"],
                                    {"name": "botas impermeables negras", "why": "x", "query": "botas impermeables"}, "n")
        assert m["name"] == wr.layer_suggestion(n)["name"] and note == m["why"], m

    def test_real_layers(self):
        for t in ["jersey de punto", "forro polar", "sobrecamisa", "sudadera"]:
            assert wr.is_layer(t, "light"), t
        for t in ["abrigo", "parka", "plumífero", "chaquetón"]:
            assert wr.is_layer(t, "warm"), t


# --- 3. single_piece
class TestSinglePiece:
    @pytest.mark.parametrize("src,exp", [("abrigo o chaquetón gris", "abrigo"), ("botas u zapatillas", "botas"),
                                         ("parka / anorak", "parka"), ("chaqueta bomber negra", "chaqueta bomber negra"),
                                         ("abrigo ó parka", "abrigo")])
    def test_single(self, src, exp):
        assert ai.single_piece(src) == exp


# --- 4. canon_slot
class TestCanonSlot:
    @pytest.mark.parametrize("s,exp", [("zapatos", "calzado"), ("botas", "calzado"), ("Calzado", "calzado"),
                                       ("capa exterior", "capa"), ("abrigo", "capa"), ("capa", "capa"),
                                       ("parte de arriba", "parte de arriba"), ("accesorio", "accesorio")])
    def test_canon(self, s, exp):
        assert ai.canon_slot(s) == exp

    def test_style_no_duplicate_layers(self):
        n = wr.needs(W(1, 4, 0))
        pieces = [{"slot": "capa exterior", "owned_id": None, "name": "chaqueta vaquera", "query": "x"},
                  {"slot": "parte de arriba", "owned_id": None, "name": "camiseta", "query": "x"},
                  {"slot": "zapatos", "owned_id": None, "name": "zapatillas", "query": "x"}]
        out, _ = ai._apply_style_weather(n, pieces, {}, None)
        capas = [p for p in out if ai.canon_slot(p["slot"]) == "capa"]
        assert len(capas) == 1 and capas[0]["name"] == wr.layer_suggestion(n)["name"]


# --- live Bergen (1 LLM call)
def poll(url, timeout=240):
    end = time.time() + timeout
    while time.time() < end:
        r = requests.get(url, headers=H, timeout=60)
        if r.status_code == 200 and r.json()["status"] != "pending":
            return r.json()
        time.sleep(5)
    raise AssertionError("timeout")


class TestLiveBergen:
    def test_outfits_bergen(self):
        r = requests.post(api_url("/outfits"), headers=H, timeout=60,
                          json={"occasion": "casual", "style": "hombre", "use_weather": True, "city": "Bergen"})
        assert r.status_code == 200, r.text
        w = r.json()["weather"]
        print("BERGEN", w)
        d = poll(api_url(f"/outfits/{r.json()['id']}"))
        assert d["status"] == "ready", d
        n = wr.needs(w)
        for o in d["outfits"]:
            mp = o["missing_piece"]
            print("OUT", o["item_ids"], "|", mp["name"], "|", mp["query"], "|", o["weather_note"])
            assert o["weather_note"]
            assert " o " not in f" {mp['name']} " and " o " not in f" {mp['query']} ", mp
            if n["level"]:
                assert wr.is_layer(mp["name"], n["level"], n["very_cold"]), mp
            if n["rainy"]:
                assert wr.is_waterproof(mp["name"]), mp
            sugg = [wr.layer_suggestion(n), wr.waterproof_shoes(n)]
            if mp["name"] in [s["name"] for s in sugg]:
                assert o["weather_note"] == mp["why"], o
