"""LLM helpers: vision tagging, outfit generation and web-searched product lookup."""
import contextvars
import json
import os
import re
import uuid
from urllib.parse import quote_plus, urlparse

import litellm
from emergentintegrations.llm.chat import ImageContent, LlmChat, StreamDone, TextDelta, UserMessage

import weather_rules as wr

MODEL = ("anthropic", "claude-sonnet-5-5")

# --- capture raw stream chunks so we can read the real web search results -------------
_collector: contextvars.ContextVar = contextvars.ContextVar("ws_collector", default=None)
_orig_acompletion = litellm.acompletion


async def _capturing_acompletion(*args, **kwargs):
    stream = await _orig_acompletion(*args, **kwargs)
    bucket = _collector.get()
    if bucket is None or not kwargs.get("stream"):
        return stream

    async def gen():
        async for chunk in stream:
            bucket.append(chunk)
            yield chunk
    return gen()


litellm.acompletion = _capturing_acompletion


def _chat(system: str) -> LlmChat:
    return LlmChat(api_key=os.environ["EMERGENT_LLM_KEY"], session_id=str(uuid.uuid4()),
                   system_message=system).with_model(*MODEL)


def _extract_json(text: str):
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    start = min([i for i in (text.find("{"), text.find("[")) if i >= 0], default=-1)
    if start < 0:
        raise ValueError("No JSON in model reply")
    end = max(text.rfind("}"), text.rfind("]"))
    return json.loads(text[start:end + 1])


async def _stream_text(chat: LlmChat, msg: UserMessage) -> str:
    out = []
    async for ev in chat.stream_message(msg):
        if isinstance(ev, TextDelta):
            out.append(ev.content)
        elif isinstance(ev, StreamDone):
            break
    return "".join(out)


# --- 1. garment analysis ----------------------------------------------------------------
TAG_KEYS = ["tipo", "color", "estilo", "ajuste", "temporada", "formalidad"]

ANALYZE_SYSTEM = (
    "Eres un estilista experto. Analizas la foto de UNA prenda y respondes solo con JSON válido en español."
)
ANALYZE_PROMPT = (
    "Analiza la prenda principal de la foto. Devuelve SOLO este JSON (valores cortos, minúsculas):\n"
    '{"es_prenda": true, "tipo": "camiseta|camisa|jersey|sudadera|chaqueta|abrigo|blazer|vaqueros|pantalón|'
    'falda|vestido|shorts|zapatillas|zapatos|botas|bolso|accesorio|...", "color": "color principal", '
    '"estilo": "casual|formal|deportivo|elegante|urbano|bohemio|minimalista|clásico", '
    '"ajuste": "ajustado|regular|holgado|oversize", "temporada": "primavera|verano|otoño|invierno|todo el año", '
    '"formalidad": "informal|semiformal|formal"}\n'
    'Si la foto no muestra ropa, pon "es_prenda": false y rellena lo que puedas.'
)


async def analyze_garment(image_b64: str) -> dict:
    chat = _chat(ANALYZE_SYSTEM)
    text = await _stream_text(chat, UserMessage(text=ANALYZE_PROMPT, file_contents=[ImageContent(image_base64=image_b64)]))
    data = _extract_json(text)
    tags = {k: str(data.get(k) or "").strip().lower()[:40] for k in TAG_KEYS}
    return {"tags": tags, "is_garment": bool(data.get("es_prenda", True))}


# --- 2. outfit generation -----------------------------------------------------------------
OCCASIONS = {"casual": "casual / día a día", "trabajo": "trabajo / oficina", "cita": "una cita", "noche": "salir de noche"}
STYLES = {"hombre": "hombre", "mujer": "mujer", "unisex": "unisex"}

OUTFIT_SYSTEM = (
    "Eres un estilista personal. Creas outfits usando EXCLUSIVAMENTE las prendas del armario que se te dan "
    "(por su id). Nunca inventes prendas del armario. Respondes solo con JSON válido en español."
)


async def generate_outfits(items: list[dict], occasion: str, style: str, weather: dict | None = None,
                           weather_line: str = "") -> list[dict]:
    wardrobe = [{"id": it["id"], **it["tags"]} for it in items]
    n = wr.needs(weather)
    weather_line = wr.rules_prompt(n, weather_line) + (
        "- Si el armario no tiene una capa adecuada, la pieza_faltante DEBE ser esa capa, antes que calzado o "
        "accesorios.\n" if n and n["level"] else "")
    note_field = ', "nota_tiempo": "frase corta"' if n else ""
    prompt = (
        f"Armario del usuario (JSON):\n{json.dumps(wardrobe, ensure_ascii=False)}\n\n"
        f"Ocasión: {OCCASIONS[occasion]}. Estilo: {STYLES[style]}.\n{weather_line}"
        "Crea 3 outfits distintos usando SOLO ids de la lista (2 a 5 prendas cada uno; puedes repetir prendas entre outfits "
        "si hay pocas). Para cada outfit identifica UNA prenda que falta y lo mejoraría (que NO esté en el armario). "
        "Nombra UNA sola prenda concreta, sin alternativas (nada de \"X o Y\").\n"
        "Devuelve SOLO este JSON:\n"
        '{"outfits": [{"nombre": "título corto", "item_ids": ["id", ...], '
        '"razon": "una sola frase de por qué funcionan juntas", '
        '"pieza_faltante": {"nombre": "p.ej. chaqueta bomber negra", "por_que": "una frase", '
        '"busqueda": "consulta corta para buscar en tiendas, en español, p.ej. chaqueta bomber negra hombre"}'
        + note_field + '}]}'
    )
    text = await _stream_text(_chat(OUTFIT_SYSTEM), UserMessage(text=prompt))
    data = _extract_json(text)
    by_id = {it["id"]: it for it in items}
    outfits = []
    for o in (data.get("outfits") or [])[:3]:
        ids = [i for i in dict.fromkeys(o.get("item_ids") or []) if i in by_id]
        if not ids:
            continue
        mp = o.get("pieza_faltante") or {}
        missing = {
            "name": single_piece(str(mp.get("nombre") or ""))[:80],
            "why": str(mp.get("por_que") or "")[:200],
            "query": single_piece(str(mp.get("busqueda") or mp.get("nombre") or ""))[:100],
        }
        note = None
        if n:
            missing, note = _apply_weather(n, [tags_text(by_id[i]) for i in ids], missing, o.get("nota_tiempo"))
        outfits.append({
            "name": str(o.get("nombre") or "Outfit")[:60],
            "item_ids": ids,
            "reason": str(o.get("razon") or "")[:300],
            "missing_piece": missing,
            "weather_note": note,
        })
    return outfits


def tags_text(item: dict) -> str:
    t = item.get("tags", {})
    return f"{t.get('tipo', '')} {t.get('estilo', '')}"


def _apply_weather(n: dict, worn: list[str], missing: dict, model_note) -> tuple[dict, str]:
    """Enforce the layer/rain rules on top of the model's choice: the layer comes before anything else."""
    has_layer = not n["level"] or any(wr.is_layer(t, n["level"], n["very_cold"]) for t in worn)
    has_waterproof = any(wr.is_waterproof(t) for t in worn)
    override = None
    if not has_layer:
        ok = wr.is_layer(missing["name"], n["level"], n["very_cold"]) and (not n["rainy"] or wr.is_waterproof(missing["name"]))
        if not ok:
            override = wr.layer_suggestion(n)
    elif n["rainy"] and not has_waterproof and not wr.is_waterproof(missing["name"]):
        override = wr.waterproof_shoes(n) if n["level"] else wr.layer_suggestion(n)
    if override:  # the model's note described its own piece, so use the rule's reason instead
        return override, override["why"]
    note = str(model_note or "").strip()[:160] or wr.default_note(n, has_layer)
    return missing, note


def single_piece(name: str) -> str:
    """'abrigo o chaquetón gris' -> 'abrigo': keep one concrete piece for the store search."""
    return re.split(r"\s+(?:o|u|ó)\s+|/", name.strip(), maxsplit=1)[0].strip()


SLOT_WORDS = {
    "calzado": ["calzado", "zapat", "bota", "mocas", "sandalia", "deportiva"],
    "capa": ["capa", "abrigo", "chaqueta", "cazadora", "exterior"],
}


def canon_slot(slot: str) -> str:
    t = wr._norm(slot)
    for key, words in SLOT_WORDS.items():
        if any(w in t for w in words):
            return key
    return t.strip()


# --- 2b. change my style -------------------------------------------------------------------
TARGET_STYLES = {
    "streetwear": "streetwear", "smart_casual": "smart casual", "minimalista": "minimalista",
    "old_money": "old money", "deportivo": "deportivo / athleisure", "clasico_casual": "casual clásico",
}
BUDGETS = {"bajo": "hasta 30 € por prenda", "medio": "entre 30 y 80 € por prenda", "alto": "más de 80 € por prenda"}
SLOTS = ["parte de arriba", "parte de abajo", "calzado", "capa", "accesorio"]

STYLE_SYSTEM = (
    "Eres un estilista personal que ayuda a cambiar de estilo. Reutilizas prendas del armario del usuario SOLO si "
    "encajan de verdad con el estilo objetivo, y propones comprar lo que falte. Respondes solo con JSON válido en español."
)


async def generate_style_outfits(items: list[dict], target: str, budget: str | None, occasion: str | None,
                                 gender: str, weather: dict | None = None, weather_line: str = "") -> list[dict]:
    wardrobe = [{"id": it["id"], **it["tags"]} for it in items]
    n = wr.needs(weather)
    rules = wr.rules_prompt(n, weather_line) + (
        '- La capa exterior va en el hueco "capa" (del armario o a comprar).\n' if n and n["level"] else "")
    note_field = ' "nota_tiempo": "frase corta",' if n else ""
    prompt = (
        f"Estilo objetivo: {TARGET_STYLES[target]}. Para: {STYLES[gender]}."
        + (f" Ocasión: {OCCASIONS[occasion]}." if occasion else "")
        + (f" Presupuesto: {BUDGETS[budget]}." if budget else "")
        + f"\nArmario del usuario (JSON, puede estar vacío):\n{json.dumps(wardrobe, ensure_ascii=False)}\n\n"
        "Crea 3 outfits COMPLETOS y distintos en ese estilo. Cada outfit tiene obligatoriamente parte de arriba, parte "
        "de abajo y calzado (o un vestido que cubra arriba y abajo), y opcionalmente una capa y/o un accesorio. "
        "Si una prenda del armario encaja, úsala poniendo su id en \"id_armario\"; si no, deja \"id_armario\": null y "
        "describe la prenda a comprar.\n" + rules +
        "Devuelve SOLO este JSON:\n"
        '{"outfits": [{"nombre": "título corto", "explicacion": "1-2 frases de por qué encaja con el estilo",'
        + note_field + ' '
        '"prendas": [{"hueco": "parte de arriba|parte de abajo|calzado|capa|accesorio", "id_armario": "id o null", '
        '"nombre": "p.ej. camisa oxford azul claro", "busqueda": "consulta corta en español para tiendas, p.ej. camisa '
        'oxford azul hombre"}]}]}'
    )
    text = await _stream_text(_chat(STYLE_SYSTEM), UserMessage(text=prompt))
    data = _extract_json(text)
    by_id = {it["id"]: it for it in items}
    outfits = []
    for o in (data.get("outfits") or [])[:3]:
        pieces = []
        for p in (o.get("prendas") or [])[:6]:
            owned = p.get("id_armario")
            owned = owned if owned in by_id else None
            name = str(p.get("nombre") or (by_id[owned]["tags"].get("tipo") if owned else "") or "prenda")[:80]
            pieces.append({
                "slot": str(p.get("hueco") or "")[:30],
                "owned_id": owned,
                "name": name if owned else single_piece(name),
                "query": "" if owned else single_piece(str(p.get("busqueda") or name))[:100],
            })
        note = None
        if pieces and n:
            pieces, note = _apply_style_weather(n, pieces, by_id, o.get("nota_tiempo"))
        if pieces:
            outfits.append({"name": str(o.get("nombre") or "Outfit")[:60],
                            "explanation": str(o.get("explicacion") or "")[:400], "pieces": pieces,
                            "weather_note": note})
    return outfits


def _apply_style_weather(n: dict, pieces: list[dict], by_id: dict, model_note) -> tuple[list[dict], str]:
    def text(p):
        return f"{tags_text(by_id[p['owned_id']])} {p['name']}" if p["owned_id"] else p["name"]

    has_layer = not n["level"] or any(wr.is_layer(text(p), n["level"], n["very_cold"]) for p in pieces)
    has_waterproof = any(wr.is_waterproof(text(p)) for p in pieces)
    fix = None
    if not has_layer:
        fix = ("capa", wr.layer_suggestion(n))
    elif n["rainy"] and not has_waterproof:
        fix = ("calzado", wr.waterproof_shoes(n)) if n["level"] else ("capa", wr.layer_suggestion(n))
    if fix:
        slot, s = fix
        pieces = [p for p in pieces if canon_slot(p["slot"]) != slot] + [
            {"slot": slot, "owned_id": None, "name": s["name"], "query": s["query"]}]
        return pieces, s["why"]
    note = str(model_note or "").strip()[:160] or wr.default_note(n, True)
    return pieces, note


# --- 3. complete the look: real products via web search ----------------------------------
STORES = {
    "Zara": ("zara.com", "https://www.zara.com/es/es/search?searchTerm={q}"),
    "Pull&Bear": ("pullandbear.com", "https://www.pullandbear.com/es/search?q={q}"),
    "Bershka": ("bershka.com", "https://www.bershka.com/es/search?q={q}"),
    "H&M": ("hm.com", "https://www2.hm.com/es_es/search-results.html?q={q}"),
    "Mango": ("mango.com", "https://shop.mango.com/es/es/search?q={q}"),
}


def store_for_url(url: str) -> str | None:
    host = (urlparse(url).hostname or "").lower()
    for name, (domain, _) in STORES.items():
        if host == domain or host.endswith("." + domain):
            return name
    return None


PRODUCT_PATTERNS = {
    "Zara": re.compile(r"-p\d{6,}\.html"),
    "Pull&Bear": re.compile(r"-l\d{6,}"),
    "Bershka": re.compile(r"c0p\d{6,}"),
    "H&M": re.compile(r"productpage\.\d+"),
    "Mango": re.compile(r"/p/"),
}


def is_product_page(store: str, url: str) -> bool:
    return bool(PRODUCT_PATTERNS[store].search(urlparse(url).path))


def store_search_links(query: str) -> list[dict]:
    q = quote_plus(query)
    return [{"store": name, "url": tpl.format(q=q)} for name, (_, tpl) in STORES.items()]


SEARCH_SYSTEM = (
    "Eres un asistente de compras. Usas la búsqueda web para encontrar productos reales a la venta en España "
    "en Zara, Pull&Bear, Bershka, H&M y Mango. Nunca inventas URLs, precios ni disponibilidad: solo usas datos "
    "que aparecen en los resultados de búsqueda. Respondes solo con JSON válido."
)


def _collect_sources(chunks) -> tuple[dict, list[dict]]:
    """Returns ({url: title}, [citation dicts]) seen in the raw web search stream."""
    urls: dict[str, str] = {}
    citations: list[dict] = []
    for c in chunks:
        if not getattr(c, "choices", None):
            continue
        delta = c.choices[0].delta
        psf = getattr(delta, "provider_specific_fields", None) or {}
        for res in psf.get("web_search_results") or []:
            for item in res.get("content") or []:
                if isinstance(item, dict) and item.get("url"):
                    urls[item["url"]] = item.get("title") or ""
        cit = psf.get("citation")
        if isinstance(cit, dict) and cit.get("url"):
            citations.append(cit)
            urls.setdefault(cit["url"], cit.get("title") or "")
    return urls, citations


def _norm_url(u: str) -> str:
    return u.split("#")[0].rstrip("/").lower()


def _price_supported(price: str, url: str, title: str, citations: list[dict]) -> bool:
    digits = re.sub(r"[^\d]", "", price or "")
    if len(digits) < 2:
        return False
    texts = [title] + [c.get("cited_text") or "" for c in citations if _norm_url(c["url"]) == _norm_url(url)]
    return any(digits in re.sub(r"[^\d]", "", t) for t in texts)


async def search_products(query: str, piece_name: str, budget: str | None = None) -> dict:
    budget_line = f" Presupuesto: {BUDGETS[budget]}; prioriza productos en ese rango." if budget in BUDGETS else ""
    prompt = (
        f'Busca a la venta "{query}" ({piece_name}) en las webs oficiales de España de Zara, Pull&Bear, Bershka, '
        "H&M y Mango. Prioriza páginas de producto concretas (no categorías). Intenta cubrir varias tiendas."
        f"{budget_line}\n"
        "Después devuelve SOLO este JSON con 2-3 productos que aparezcan en los resultados de búsqueda:\n"
        '{"productos": [{"nombre": "...", "tienda": "Zara|Pull&Bear|Bershka|H&M|Mango", '
        '"precio": "precio tal cual aparece en el resultado o null", "url": "URL exacta del resultado", '
        '"imagen": "URL de imagen si aparece en el resultado, si no null"}]}'
    )
    chat = _chat(SEARCH_SYSTEM).with_tools([{"type": "web_search_20250305", "name": "web_search", "max_uses": 4}])
    bucket: list = []
    token = _collector.set(bucket)
    try:
        text = await _stream_text(chat, UserMessage(text=prompt))
    finally:
        _collector.reset(token)

    urls, citations = _collect_sources(bucket)
    seen_norm = {_norm_url(u): u for u in urls}
    try:
        data = _extract_json(text)
        candidates = data.get("productos") or [] if isinstance(data, dict) else []
    except (ValueError, json.JSONDecodeError):
        candidates = []

    products, used = [], set()
    for p in candidates:
        url = str(p.get("url") or "")
        real = seen_norm.get(_norm_url(url))
        if not real or _norm_url(real) in used:
            continue  # never show a link that was not in the search results
        store = store_for_url(real)
        if not store or not is_product_page(store, real):
            continue  # category/listing pages are covered by the store search links
        price = str(p.get("precio") or "").strip()
        products.append({
            "name": str(p.get("nombre") or urls.get(real) or "Producto")[:120],
            "store": store,
            "price": price if price and _price_supported(price, real, urls.get(real, ""), citations) else None,
            "url": real,
            "image": None,
        })
        used.add(_norm_url(real))
        if len(products) == 3:
            break
    return {"products": products, "search_links": store_search_links(query)}
