# Manual check: fresh (uncached) Completa el look search for outfits of an existing device.
import sys
import time

import requests

from conftest import api_url

dev = sys.argv[1]
H = {"X-Device-Id": dev}
s = requests.get(api_url("/outfits/latest"), headers=H, timeout=30).json()
print("set", s["id"], s["status"], [o["missing_piece"]["query"] for o in s["outfits"]])
for idx in range(len(s["outfits"])):
    t0 = time.time()
    d = requests.post(api_url("/looks"), headers=H, json={"outfit_set_id": s["id"], "index": idx}, timeout=30).json()
    print(idx, "initial", d["status"], d["cached"], d["piece"]["query"])
    if d["cached"]:
        continue
    while d["status"] == "pending" and time.time() - t0 < 280:
        time.sleep(6)
        d = requests.get(api_url(f"/looks/{d['id']}"), headers=H, timeout=30).json()
    print(idx, "final", d["status"], round(time.time() - t0), "s", d["error"])
    for p in d["products"]:
        print("   ", p["store"], p["price"], p["name"][:50], p["url"])
    break
