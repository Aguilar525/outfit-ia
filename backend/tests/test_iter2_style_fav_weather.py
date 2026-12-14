# Armario AI iteration 2: weather endpoint, "Cambia tu estilo" (style-outfits), favourites CRUD + isolation.
import time
import uuid

import pytest
import requests

from tests.conftest import api_url

DEV = f"TEST-st-{uuid.uuid4().hex[:12]}"   # device with zero garments
OTHER = f"TEST-so-{uuid.uuid4().hex[:12]}"
H = {"X-Device-Id": DEV}
HO = {"X-Device-Id": OTHER}
STATE: dict = {}


def poll(url, headers, done, timeout=240, every=5):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        last = requests.get(url, headers=headers, timeout=60)
        if last.status_code == 200 and done(last.json()):
            return last.json()
        time.sleep(every)
    raise AssertionError(f"timeout polling {url}: {last.status_code if last else None} {last.text[:300] if last else ''}")


# --- weather
class TestWeather:
    def test_city(self):
        r = requests.get(api_url("/weather"), params={"city": "Madrid"}, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["place"] == "Madrid"
        for k in ("temp_min", "temp_max", "rain_prob", "temp_now"):
            assert isinstance(d[k], int), (k, d)
        assert d["temp_min"] <= d["temp_max"] and 0 <= d["rain_prob"] <= 100
        assert isinstance(d["description"], str) and d["description"]

    def test_latlon(self):
        r = requests.get(api_url("/weather"), params={"lat": 40.4, "lon": -3.7}, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json()["place"] == "Tu ubicación"

    def test_unknown_city_404(self):
        r = requests.get(api_url("/weather"), params={"city": "Xqzzqplkville"}, timeout=30)
        assert r.status_code == 404 and r.json()["detail"]

    def test_no_params_400(self):
        assert requests.get(api_url("/weather"), timeout=30).status_code == 400
        assert requests.get(api_url("/weather"), params={"lat": 40.4}, timeout=30).status_code == 400

    def test_out_of_range_latlon(self):
        r = requests.get(api_url("/weather"), params={"lat": 999, "lon": 999}, timeout=30)
        print("OUT OF RANGE", r.status_code, r.text[:200])
        assert r.status_code in (400, 422), f"expected validation error, got {r.status_code}"


# --- change my style
class TestStyleOutfits:
    def test_invalid_target_422(self):
        r = requests.post(api_url("/style-outfits"), headers=H, json={"target": "punk", "gender": "hombre"}, timeout=30)
        assert r.status_code == 422

    def test_latest_none(self):
        assert requests.get(api_url("/style-outfits/latest"), headers=H, timeout=30).json() is None

    def test_generate_zero_garments(self):
        r = requests.post(api_url("/style-outfits"), headers=H,
                          json={"target": "old_money", "gender": "hombre", "budget": "medio", "occasion": "cita"},
                          timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "pending" and d["target"] == "old_money"
        d = poll(api_url(f"/style-outfits/{d['id']}"), H, lambda s: s["status"] != "pending", timeout=280)
        assert d["status"] == "ready", d
        assert len(d["outfits"]) == 3, d["outfits"]
        for o in d["outfits"]:
            assert o["name"]
            slots = {p["slot"] for p in o["pieces"]}
            # slots are Spanish (ai.SLOTS); a dress may cover top+bottom
            assert "calzado" in slots and ({"parte de arriba", "parte de abajo"} <= slots
                                           or any("vestido" in p["name"].lower() for p in o["pieces"])), slots
            for p in o["pieces"]:
                assert p["owned_id"] is None, p  # no garments on this device
                assert p["name"] and p["query"]
        print("STYLE", [(o["name"], [p["name"] for p in o["pieces"]]) for o in d["outfits"]])
        STATE["style"] = d

    def test_latest_and_isolation(self):
        d = requests.get(api_url("/style-outfits/latest"), headers=H, timeout=30).json()
        assert d["id"] == STATE["style"]["id"]
        assert requests.get(api_url(f"/style-outfits/{d['id']}"), headers=HO, timeout=30).status_code == 404

    def test_existing_device_owned_ids_valid(self):
        hd = {"X-Device-Id": "test-device-0001"}
        d = requests.get(api_url("/style-outfits/latest"), headers=hd, timeout=30).json()
        if not d or d["status"] != "ready":
            pytest.skip("no ready style set for test-device-0001")
        ids = {g["id"] for g in requests.get(api_url("/garments"), headers=hd, timeout=30).json()}
        owned = [p["owned_id"] for o in d["outfits"] for p in o["pieces"] if p["owned_id"]]
        assert set(owned) <= ids, (owned, ids)
        print("OWNED reused:", len(owned))


# --- favourites
class TestFavorites:
    def body(self, key="TEST_k1"):
        return {"kind": "style", "source_key": key, "outfit": {"name": "TEST_look", "pieces": []},
                "context": {"target": "old_money"}}

    def test_empty(self):
        assert requests.get(api_url("/favorites"), headers=H, timeout=30).json() == []

    def test_bad_outfit_400(self):
        r = requests.post(api_url("/favorites"), headers=H, json={"kind": "style", "source_key": "x", "outfit": {}}, timeout=30)
        assert r.status_code == 400
        r = requests.post(api_url("/favorites"), headers=H, json={**self.body(), "kind": "nope"}, timeout=30)
        assert r.status_code == 422

    def test_create_idempotent(self):
        a = requests.post(api_url("/favorites"), headers=H, json=self.body(), timeout=30).json()
        b = requests.post(api_url("/favorites"), headers=H, json=self.body(), timeout=30).json()
        assert a["id"] == b["id"] and a["outfit"]["name"] == "TEST_look"
        lst = requests.get(api_url("/favorites"), headers=H, timeout=30).json()
        assert [f["id"] for f in lst] == [a["id"]]
        assert lst[0]["context"]["target"] == "old_money"
        STATE["fav"] = a["id"]

    def test_isolation(self):
        assert requests.get(api_url("/favorites"), headers=HO, timeout=30).json() == []
        assert requests.delete(api_url(f"/favorites/{STATE['fav']}"), headers=HO, timeout=30).status_code == 404

    def test_delete_and_restore(self):
        r = requests.delete(api_url(f"/favorites/{STATE['fav']}"), headers=H, timeout=30)
        assert r.status_code == 200 and r.json()["ok"] is True
        assert requests.get(api_url("/favorites"), headers=H, timeout=30).json() == []
        again = requests.post(api_url("/favorites"), headers=H, json=self.body(), timeout=30).json()
        assert again["id"] == STATE["fav"]
        lst = requests.get(api_url("/favorites"), headers=H, timeout=30).json()
        assert [f["id"] for f in lst] == [STATE["fav"]]
        requests.delete(api_url(f"/favorites/{STATE['fav']}"), headers=H, timeout=30)

    def test_delete_unknown_404(self):
        assert requests.delete(api_url("/favorites/nope"), headers=H, timeout=30).status_code == 404
