# Armario AI backend regression: device id, garments (upload/analyze/image/patch/reanalyze/delete),
# outfits (generate/latest/<2 garments), looks (web search products + cache).
import time
import uuid
from pathlib import Path
from urllib.parse import urlparse

import pytest
import requests

from tests.conftest import api_url

FIX = Path(__file__).parent / "fixtures"
DEV = f"TEST-dev-{uuid.uuid4().hex[:12]}"
OTHER = f"TEST-oth-{uuid.uuid4().hex[:12]}"
H = {"X-Device-Id": DEV}
HO = {"X-Device-Id": OTHER}
STATE: dict = {}
DOMAINS = ("zara.com", "pullandbear.com", "bershka.com", "hm.com", "mango.com")


def poll(url, headers, done, timeout=240, every=4):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        r = requests.get(url, headers=headers, timeout=60)
        last = r
        if r.status_code == 200 and done(r.json()):
            return r.json()
        time.sleep(every)
    raise AssertionError(f"timeout polling {url}: {last.status_code if last else None} {last.text[:300] if last else ''}")


def upload(name, headers=H):
    with open(FIX / name, "rb") as f:
        return requests.post(api_url("/garments"), headers=headers,
                             files={"file": (name, f, "image/jpeg")}, timeout=90)


# --- device id validation
class TestDeviceId:
    @pytest.mark.parametrize("hdr", [None, "short", "bad_chars_!!!!", "a" * 65])
    def test_invalid_device(self, hdr):
        headers = {"X-Device-Id": hdr} if hdr else {}
        r = requests.get(api_url("/garments"), headers=headers, timeout=30)
        assert r.status_code == 400, r.text

    def test_outfits_need_two_ready(self):
        r = requests.post(api_url("/outfits"), headers=HO, json={"occasion": "casual", "style": "unisex"}, timeout=30)
        assert r.status_code == 400
        assert "2 prendas" in r.json()["detail"]

    def test_invalid_occasion_422(self):
        r = requests.post(api_url("/outfits"), headers=H, json={"occasion": "boda", "style": "unisex"}, timeout=30)
        assert r.status_code == 422


# --- garments
class TestGarments:
    def test_upload_bad_file(self):
        r = requests.post(api_url("/garments"), headers=H, files={"file": ("x.txt", b"hello", "text/plain")}, timeout=30)
        assert r.status_code == 400

    def test_upload_two(self):
        ids = []
        for n in ("shirt.jpg", "jeans.jpg"):
            r = upload(n)
            assert r.status_code == 200, r.text
            d = r.json()
            assert d["status"] == "analyzing" and d["id"]
            assert "storage_path" not in d and "device_id" not in d
            ids.append(d["id"])
        STATE["ids"] = ids

    def test_analysis_ready_with_tags(self):
        ids = STATE["ids"]
        for gid in ids:
            d = poll(api_url(f"/garments/{gid}"), H, lambda g: g["status"] != "analyzing", timeout=180)
            assert d["status"] == "ready", d
            t = d["tags"]
            assert t["tipo"] and t["color"] and t["formalidad"], t
            print(gid, t)
        lst = requests.get(api_url("/garments"), headers=H, timeout=30).json()
        assert {g["id"] for g in lst} == set(ids)

    def test_image_and_isolation(self):
        gid = STATE["ids"][0]
        r = requests.get(api_url(f"/garments/{gid}/image"), params={"d": DEV}, timeout=60)
        assert r.status_code == 200 and r.headers["content-type"].startswith("image/jpeg")
        assert r.content[:2] == b"\xff\xd8" and len(r.content) > 1000
        assert requests.get(api_url(f"/garments/{gid}/image"), params={"d": OTHER}, timeout=30).status_code == 404
        assert requests.get(api_url(f"/garments/{gid}/image"), timeout=30).status_code == 422
        assert requests.get(api_url(f"/garments/{gid}"), headers=HO, timeout=30).status_code == 404
        assert requests.get(api_url("/garments"), headers=HO, timeout=30).json() == []
        assert requests.delete(api_url(f"/garments/{gid}"), headers=HO, timeout=30).status_code == 404

    def test_patch_tags(self):
        gid = STATE["ids"][0]
        tags = {"tipo": " Camisa ", "color": "Azul", "estilo": "casual", "ajuste": "regular",
                "temporada": "verano", "formalidad": "informal"}
        r = requests.patch(api_url(f"/garments/{gid}"), headers=H, json={"tags": tags}, timeout=30)
        assert r.status_code == 200 and r.json()["tags"]["tipo"] == "camisa"
        g = requests.get(api_url(f"/garments/{gid}"), headers=H, timeout=30).json()
        assert g["tags"]["color"] == "azul"
        assert requests.patch(api_url(f"/garments/{gid}"), headers=HO, json={"tags": tags}, timeout=30).status_code == 404


# --- outfits
class TestOutfits:
    def test_generate(self):
        r = requests.post(api_url("/outfits"), headers=H, json={"occasion": "casual", "style": "hombre"}, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "pending"
        d = poll(api_url(f"/outfits/{d['id']}"), H, lambda s: s["status"] != "pending", timeout=240)
        assert d["status"] == "ready", d
        assert 1 <= len(d["outfits"]) <= 3
        for o in d["outfits"]:
            assert set(o["item_ids"]) <= set(STATE["ids"])
            assert o["reason"] and o["missing_piece"]["name"]
        assert d["weather"] is None
        STATE["set"] = d["id"]
        STATE["piece"] = d["outfits"][0]["missing_piece"]

    # weather-aware outfits (city path)
    def test_generate_with_weather_city(self):
        r = requests.post(api_url("/outfits"), headers=H, json={"occasion": "casual", "style": "hombre",
                          "use_weather": True, "city": "Madrid"}, timeout=60)
        assert r.status_code == 200, r.text
        d = r.json()
        w = d["weather"]
        assert w and w["place"] == "Madrid" and isinstance(w["temp_max"], int)
        d = poll(api_url(f"/outfits/{d['id']}"), H, lambda s: s["status"] != "pending", timeout=240)
        assert d["status"] == "ready", d
        assert d["weather"]["place"] == "Madrid"
        STATE["latest"] = d["id"]
        print("WEATHER OUTFITS", [o.get("reason") for o in d["outfits"]])

    def test_weather_unknown_city_outfits(self):
        r = requests.post(api_url("/outfits"), headers=H, json={"occasion": "casual", "style": "hombre",
                          "use_weather": True, "city": "Xqzzqplkville"}, timeout=60)
        assert r.status_code == 404
        r = requests.post(api_url("/outfits"), headers=H, json={"occasion": "casual", "style": "hombre",
                          "use_weather": True}, timeout=60)
        assert r.status_code == 400

    def test_latest_and_isolation(self):
        d = requests.get(api_url("/outfits/latest"), headers=H, timeout=30).json()
        assert d["id"] == STATE.get("latest", STATE["set"])
        assert requests.get(api_url(f"/outfits/{STATE['set']}"), headers=HO, timeout=30).status_code == 404
        assert requests.get(api_url("/outfits/latest"), headers=HO, timeout=30).json() is None


def look_body():
    p = STATE["piece"]
    return {"name": p["name"], "why": p.get("why", ""), "query": p.get("query", ""), "style": "hombre"}


# --- complete the look
class TestLooks:
    def test_empty_name(self):
        r = requests.post(api_url("/looks"), headers=H, json={"name": "   "}, timeout=30)
        assert r.status_code == 400

    def test_search_products(self):
        r = requests.post(api_url("/looks"), headers=H, json=look_body(), timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert len(d["search_links"]) == 5
        if d["status"] != "ready":
            d = poll(api_url(f"/looks/{d['id']}"), H, lambda x: x["status"] != "pending", timeout=280, every=6)
        assert d["piece"]["name"] == STATE["piece"]["name"]
        print("LOOK", d["status"], d.get("cached"), d["products"], d.get("error"))
        assert d["status"] == "ready", d
        for p in d["products"]:
            host = urlparse(p["url"]).hostname
            assert any(host == x or host.endswith("." + x) for x in DOMAINS), p
            assert p["store"] in ("Zara", "Pull&Bear", "Bershka", "H&M", "Mango")
        assert {s["store"] for s in d["search_links"]} == {"Zara", "Pull&Bear", "Bershka", "H&M", "Mango"}
        STATE["products"] = d["products"]

    def test_cached_second_call(self):
        r = requests.post(api_url("/looks"), headers=H, json=look_body(), timeout=30)
        d = r.json()
        assert d["status"] == "ready" and d["cached"] is True
        assert d["products"] == STATE["products"]
        assert requests.get(api_url(f"/looks/{d['id']}"), headers=HO, timeout=30).status_code == 404


# --- reanalyze + delete (cleanup)
class TestReanalyzeDelete:
    def test_reanalyze(self):
        gid = STATE["ids"][1]
        r = requests.post(api_url(f"/garments/{gid}/reanalyze"), headers=H, timeout=60)
        assert r.status_code == 200 and r.json()["status"] == "analyzing"
        d = poll(api_url(f"/garments/{gid}"), H, lambda g: g["status"] != "analyzing", timeout=180)
        assert d["status"] == "ready"

    def test_delete(self):
        for gid in STATE["ids"]:
            r = requests.delete(api_url(f"/garments/{gid}"), headers=H, timeout=30)
            assert r.status_code == 200 and r.json()["ok"] is True
            assert requests.get(api_url(f"/garments/{gid}"), headers=H, timeout=30).status_code == 404
        assert requests.get(api_url("/garments"), headers=H, timeout=30).json() == []

    def test_deleted_image_not_served(self):
        gid = STATE["ids"][0]
        r = requests.get(api_url(f"/garments/{gid}/image"), params={"d": DEV}, timeout=30)
        assert r.status_code == 404, f"soft-deleted garment image still served: {r.status_code}"
