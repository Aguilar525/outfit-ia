"""Deterministic weather rules for outfits: which outer layer is required and a short note."""
import unicodedata

WARM_LAYERS = ["abrigo", "parka", "plumifero", "anorak", "chaqueton", "gabardina", "trench", "cazadora",
               "chaqueta", "bomber", "chubasquero", "impermeable", "cortavientos", "acolchad", "chaleco acolchado"]
LIGHT_LAYERS = ["sudadera", "hoodie", "jersey", "cardigan", "rebeca", "blazer", "americana", "sobrecamisa",
                "chaleco", "chaqueta de punto", "forro polar", "chaqueta polar", "sudadera polar", "jersey de punto"]
NOT_LAYERS = ["camiseta", "polo", "camisa polar", "top "]
NON_GARMENT = ["bota", "zapat", "deportiva", "mocas", "sandalia", "calzado", "gorro", "gorra", "paraguas", "bolso",
               "bufanda", "guante", "mochila", "calcetin", "pantalon", "vaqueros", "falda", "short"]
WARM_LININGS = ["forro", "borrego", "sherpa", "acolchad"]
WATERPROOF = ["impermeable", "chubasquero", "gabardina", "trench", "parka", "anorak", "botas de agua", "cortavientos"]


def _norm(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", (text or "").lower()) if unicodedata.category(c) != "Mn")


def needs(w: dict | None) -> dict | None:
    if not w:
        return None
    tmin, tmax, rain = w["temp_min"], w["temp_max"], w["rain_prob"]
    level = "warm" if tmin < 8 else "light" if tmin < 15 else None
    return {"level": level, "very_cold": tmin < 3, "wide": tmax - tmin >= 10, "rainy": rain >= 50, "tmin": tmin, "tmax": tmax, "rain": rain}


def is_layer(text: str, level: str | None, very_cold: bool = False) -> bool:
    t = _norm(text)
    words = WARM_LAYERS if level == "warm" else WARM_LAYERS + LIGHT_LAYERS
    if not any(w in t for w in words):
        return False
    # a t-shirt/polo is never an outer layer, whatever fabric word it carries
    if any(t.startswith(x.strip()) for x in NOT_LAYERS) or any(x in t for x in NON_GARMENT):
        return False
    # an unlined denim jacket is not enough below 3°
    if very_cold and "vaquer" in t and not any(x in t for x in WARM_LININGS):
        return False
    return True


def is_waterproof(text: str) -> bool:
    t = _norm(text)
    return any(w in t for w in WATERPROOF)


def layer_suggestion(n: dict) -> dict:
    tmin, tmax = n["tmin"], n["tmax"]
    if n["rainy"]:
        warm = tmin < 8
        name = query = "parka impermeable acolchada" if warm else "chaqueta impermeable"
        why = f"Con {tmin}° y {n['rain']}% de lluvia, una capa impermeable te mantiene seco y abrigado."
        if n["wide"]:
            why += f" Quítatela cuando suba a {tmax}°."
    elif tmin < 3:
        name, query = "abrigo acolchado", "abrigo acolchado"
        why = (f"Con {tmin}° por la mañana necesitas abrigo; quítatelo a mediodía cuando suba a {tmax}°."
               if n["wide"] else f"Con {tmin}° necesitas un abrigo de verdad.")
    elif tmin < 8:
        name, query = ("chaqueta acolchada ligera", "chaqueta acolchada ligera") if n["wide"] else ("chaquetón de lana", "chaqueton lana")
        why = (f"De {tmin}° a {tmax}°: una chaqueta que puedas quitarte cuando suba la temperatura."
               if n["wide"] else f"Con {tmin}° todo el día, una capa de abrigo es imprescindible.")
    else:
        name, query = ("sobrecamisa", "sobrecamisa") if n["wide"] else ("jersey de punto", "jersey punto")
        why = (f"De {tmin}° a {tmax}°: una capa ligera fácil de quitar a mediodía."
               if n["wide"] else f"Con {tmin}° conviene una capa de punto encima.")
    return {"name": name, "why": why, "query": query}


def waterproof_shoes(n: dict) -> dict:
    return {"name": "botas impermeables", "why": f"Con {n['rain']}% de lluvia, mejor un calzado que aguante el agua.",
            "query": "botas impermeables"}


def rules_prompt(n: dict | None, weather_line: str) -> str:
    if not n:
        return ""
    lines = [f"TIEMPO: {weather_line}", "REGLAS DEL TIEMPO (obligatorias, aplícalas a CADA outfit):",
             f"- Ten en cuenta todo el rango: mínima {n['tmin']}° (mañana/noche) y máxima {n['tmax']}°."]
    if n["level"] == "warm":
        lines.append("- Hace frío: cada outfit DEBE incluir una capa exterior de abrigo (abrigo, parka, chaquetón, "
                     "cazadora o chaqueta).")
    elif n["level"] == "light":
        lines.append("- Hace fresco: cada outfit DEBE incluir una capa exterior (sudadera, jersey, sobrecamisa o "
                     "chaqueta ligera).")
    if n["wide"]:
        lines.append("- El rango es amplio: prefiere una capa fácil de quitar encima de una prenda ligera.")
    if n["rainy"]:
        lines.append(f"- Probabilidad de lluvia {n['rain']}%: prioriza chaqueta impermeable y calzado que aguante agua.")
    lines.append('- Incluye "nota_tiempo": una frase corta explicando la elección por el tiempo, '
                 'p.ej. "Con 4° por la mañana, añade una chaqueta".')
    return "\n".join(lines) + "\n"


def default_note(n: dict, has_layer: bool) -> str:
    if n["level"] and not has_layer:
        return f"Con {n['tmin']}° por la mañana, añade una capa: te falta una en tu armario."
    if n["level"]:
        extra = ", fácil de quitar cuando suba a " + f"{n['tmax']}°" if n["wide"] else ""
        return f"Con {n['tmin']}° por la mañana, lleva la capa exterior{extra}."
    if n["rainy"]:
        return f"Hay {n['rain']}% de lluvia: elige calzado que aguante el agua."
    return f"Entre {n['tmin']}° y {n['tmax']}°: no necesitas capa de abrigo."
