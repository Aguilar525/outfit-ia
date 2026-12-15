# Armario AI — PRD

## Original problem statement
Mobile app (Spanish UI) that helps people decide what to wear: upload 5-10 clothing photos → Claude Sonnet vision extracts tipo, color, estilo, ajuste, temporada, formalidad as editable tags → "Generar outfits" creates 3 outfits using ONLY user's items (occasion: casual/trabajo/cita/noche; style: hombre/mujer/unisex) with a one-sentence reason → "Completa el look": one missing piece per outfit, web search for real products in Zara, Pull&Bear, Bershka, H&M, Mango (2-3 results: name, store, price, link). Never invent URLs/prices; fallback to store search links; cache per query; clear loading/error states. Out of scope: accounts, payments, catalog, social.

## User choices
Emergent managed storage · AI with built-in web search (Emergent key) · Spain/EUR default.

## Architecture
- Backend FastAPI (`server.py`, `ai.py`, `storage.py`), MongoDB (garments, outfit_sets, looks, search_cache). Anonymous device id header `X-Device-Id`.
- Photos resized with Pillow → Emergent Object Storage; served via `/api/garments/{id}/image?d=`.
- Claude Sonnet (claude-sonnet-5-5) for vision tagging, outfit generation and web search (Anthropic web_search). Raw search results are captured; only URLs present in results, on the 5 store domains and matching product-page patterns are shown. Prices shown only if found in cited search text. Background jobs + polling; model calls serialized with a lock + timeouts. Search cache 24h per query.
- Expo Router stack: `/` Armario, `/garment/[id]` modal, `/outfits`, `/look`.

## Implemented (2026-12-14)
- Upload (camera with permission flow / gallery multi-select), AI tagging, editable tags, re-analyze, delete
- Outfit generation with occasion/style chips
- Complete the look with verified product links + store search fallback links + cache badge
- Tested: backend 19/20 → fixed (deleted image, product-page filter, back fallback, look error state, timeouts)

## Backlog
- P1: Product images when verifiable; more reliable price extraction
- P1: Save favourite outfits
- P2: Weather-aware suggestions, share outfit card, dark mode

## Iteration 2 (2026-12-14)
- Favourites: heart on wardrobe outfits and style looks; Favoritos screen (soft delete, per-device)
- Weather looks: Open-Meteo (no key); device location with permission flow or typed city; toggle on by default; outfits adapted + "Adaptados al tiempo" line
- Cambia tu estilo: 6 target styles, gender, optional budget/occasion; 3 complete looks reusing owned garments; inline verified store search per item to buy (budget-aware, cached)
- Tested: backend 36/37 → fixed (lat/lon validation, 503 weather), UI polish (weather panel above generate, fav busy/error)

## Backlog
- Product images when verifiable; better price extraction
- Share outfit card; affiliate links; dark mode

## Iteration 3 (2026-12-14) — weather layers bug fix
- weather_rules.py: deterministic rules (min<15 layer, <8 warm, <3 very cold, wide range ≥10° easy-off, rain ≥50% waterproof); layer detection excludes shoes/accessories
- Outfits + Cambia tu estilo: model prompted with rules, then server enforces: missing piece / 'capa' piece replaced by required layer first; weather_note per outfit shown on cards
- Style screen got the weather panel; stale hint on city change; city saved only on successful lookup
- Tested iterations 3-5: 90+ backend tests pass, frontend verified
