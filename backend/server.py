import asyncio
import base64
import io
import logging
import os
import re
import uuid
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal, Optional

from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, File, Header, HTTPException, Query, Response, UploadFile
from motor.motor_asyncio import AsyncIOMotorClient
from PIL import Image, ImageOps
from pydantic import BaseModel
from pymongo import ASCENDING, DESCENDING, IndexModel
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import ai  # noqa: E402
from storage import APP_NAME, get_object, put_object  # noqa: E402

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

INDEXES: dict[str, list[IndexModel]] = {
    "garments": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("device_id", ASCENDING), ("created_at", DESCENDING)], name="device_created"),
    ],
    "outfit_sets": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("device_id", ASCENDING), ("created_at", DESCENDING)], name="device_created"),
    ],
    "looks": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "search_cache": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)

app = FastAPI()


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}

api_router = APIRouter(prefix="/api")

# One model request at a time (the Universal Key allows one in-flight request).
LLM_LOCK = asyncio.Lock()
MAX_GARMENTS = 20
MAX_BYTES = 15 * 1024 * 1024
CACHE_TTL = timedelta(hours=24)
LLM_TIMEOUT = 90
_tasks: set = set()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def spawn(coro):
    t = asyncio.create_task(coro)
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


def device(x_device_id: Optional[str]) -> str:
    if not x_device_id or not re.fullmatch(r"[A-Za-z0-9-]{8,64}", x_device_id):
        raise HTTPException(400, "Falta el identificador del dispositivo")
    return x_device_id


def llm_error_message(exc: Exception) -> str:
    s = str(exc).lower()
    if "budget" in s or "402" in s:
        return "Se agotó el saldo de la IA. Recarga el saldo de tu clave universal en Emergent."
    if "429" in s or "concurrency" in s:
        return "La IA está ocupada. Inténtalo de nuevo en unos segundos."
    return "La IA no pudo completar la tarea. Inténtalo de nuevo."


# ---------------------------------------------------------------- models
class Tags(BaseModel):
    tipo: str = ""
    color: str = ""
    estilo: str = ""
    ajuste: str = ""
    temporada: str = ""
    formalidad: str = ""


class Garment(BaseModel):
    id: str
    status: Literal["analyzing", "ready", "error"]
    tags: Tags
    is_garment: bool = True
    error: Optional[str] = None
    created_at: str


class TagsUpdate(BaseModel):
    tags: Tags


class OutfitRequest(BaseModel):
    occasion: Literal["casual", "trabajo", "cita", "noche"]
    style: Literal["hombre", "mujer", "unisex"]


class LookRequest(BaseModel):
    outfit_set_id: str
    index: int


def garment_out(doc: dict) -> Garment:
    return Garment(id=doc["id"], status=doc["status"], tags=Tags(**doc.get("tags", {})),
                   is_garment=doc.get("is_garment", True), error=doc.get("error"), created_at=doc["created_at"])


# ---------------------------------------------------------------- garments
def prepare_image(raw: bytes) -> bytes:
    img = Image.open(io.BytesIO(raw))
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((1280, 1280))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return buf.getvalue()


async def analyze_task(garment_id: str, jpeg: bytes):
    try:
        async with LLM_LOCK:
            result = await asyncio.wait_for(ai.analyze_garment(base64.b64encode(jpeg).decode()), LLM_TIMEOUT)
        await db.garments.update_one({"id": garment_id}, {"$set": {"status": "ready", **result}})
    except Exception as exc:
        logger.exception("analysis failed for %s", garment_id)
        await db.garments.update_one({"id": garment_id}, {"$set": {"status": "error", "error": llm_error_message(exc)}})


@api_router.post("/garments", response_model=Garment)
async def upload_garment(file: UploadFile = File(...), x_device_id: Optional[str] = Header(None)):
    dev = device(x_device_id)
    count = await db.garments.count_documents({"device_id": dev, "is_deleted": False})
    if count >= MAX_GARMENTS:
        raise HTTPException(400, f"Máximo {MAX_GARMENTS} prendas en el armario")
    raw = await file.read()
    if len(raw) > MAX_BYTES:
        raise HTTPException(413, "La foto es demasiado grande")
    try:
        jpeg = await run_in_threadpool(prepare_image, raw)
    except Exception:
        raise HTTPException(400, "No pudimos leer la imagen. Usa JPG, PNG o WEBP.")
    gid = str(uuid.uuid4())
    path = f"{APP_NAME}/garments/{dev}/{gid}.jpg"
    try:
        result = await run_in_threadpool(put_object, path, jpeg, "image/jpeg")
    except Exception as exc:
        logger.error("storage upload failed: %s", exc)
        raise HTTPException(502, "No pudimos guardar la foto. Inténtalo de nuevo.")
    doc = {"id": gid, "device_id": dev, "storage_path": result["path"], "status": "analyzing",
           "tags": Tags().model_dump(), "is_garment": True, "error": None, "is_deleted": False, "created_at": now_iso()}
    await db.garments.insert_one(doc.copy())
    spawn(analyze_task(gid, jpeg))
    return garment_out(doc)


@api_router.get("/garments", response_model=list[Garment])
async def list_garments(x_device_id: Optional[str] = Header(None)):
    dev = device(x_device_id)
    docs = await db.garments.find({"device_id": dev, "is_deleted": False}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return [garment_out(d) for d in docs]


@api_router.get("/garments/{gid}", response_model=Garment)
async def get_garment(gid: str, x_device_id: Optional[str] = Header(None)):
    doc = await db.garments.find_one({"id": gid, "device_id": device(x_device_id), "is_deleted": False}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Prenda no encontrada")
    return garment_out(doc)


@api_router.patch("/garments/{gid}", response_model=Garment)
async def update_garment(gid: str, body: TagsUpdate, x_device_id: Optional[str] = Header(None)):
    tags = {k: v.strip().lower()[:40] for k, v in body.tags.model_dump().items()}
    doc = await db.garments.find_one_and_update(
        {"id": gid, "device_id": device(x_device_id), "is_deleted": False},
        {"$set": {"tags": tags, "status": "ready", "error": None, "is_garment": True}},
        projection={"_id": 0}, return_document=True)
    if not doc:
        raise HTTPException(404, "Prenda no encontrada")
    return garment_out(doc)


@api_router.post("/garments/{gid}/reanalyze", response_model=Garment)
async def reanalyze_garment(gid: str, x_device_id: Optional[str] = Header(None)):
    doc = await db.garments.find_one({"id": gid, "device_id": device(x_device_id), "is_deleted": False}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Prenda no encontrada")
    try:
        data, _ = await run_in_threadpool(get_object, doc["storage_path"])
    except Exception:
        raise HTTPException(502, "No pudimos cargar la foto. Inténtalo de nuevo.")
    await db.garments.update_one({"id": gid}, {"$set": {"status": "analyzing", "error": None}})
    spawn(analyze_task(gid, data))
    doc.update(status="analyzing", error=None)
    return garment_out(doc)


@api_router.delete("/garments/{gid}")
async def delete_garment(gid: str, x_device_id: Optional[str] = Header(None)):
    res = await db.garments.update_one({"id": gid, "device_id": device(x_device_id)}, {"$set": {"is_deleted": True}})
    if not res.matched_count:
        raise HTTPException(404, "Prenda no encontrada")
    return {"ok": True}


# Images are loaded by <img>/expo-image, so the device id comes as a query param.
@api_router.get("/garments/{gid}/image")
async def garment_image(gid: str, d: str = Query(...)):
    doc = await db.garments.find_one({"id": gid, "device_id": device(d), "is_deleted": False}, {"_id": 0, "storage_path": 1})
    if not doc:
        raise HTTPException(404, "Imagen no encontrada")
    try:
        data, _ = await run_in_threadpool(get_object, doc["storage_path"])
    except Exception:
        raise HTTPException(502, "No pudimos cargar la imagen")
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


# ---------------------------------------------------------------- outfits
async def outfits_task(set_id: str, items: list[dict], occasion: str, style: str):
    try:
        async with LLM_LOCK:
            outfits = await asyncio.wait_for(ai.generate_outfits(items, occasion, style), LLM_TIMEOUT)
        if not outfits:
            raise ValueError("empty")
        await db.outfit_sets.update_one({"id": set_id}, {"$set": {"status": "ready", "outfits": outfits}})
    except Exception as exc:
        logger.exception("outfit generation failed")
        await db.outfit_sets.update_one({"id": set_id}, {"$set": {"status": "error", "error": llm_error_message(exc)}})


def set_out(doc: dict) -> dict:
    return {k: doc.get(k) for k in ("id", "status", "occasion", "style", "outfits", "error", "created_at")}


@api_router.post("/outfits")
async def create_outfits(body: OutfitRequest, x_device_id: Optional[str] = Header(None)):
    dev = device(x_device_id)
    items = await db.garments.find({"device_id": dev, "is_deleted": False, "status": "ready"},
                                   {"_id": 0, "id": 1, "tags": 1}).to_list(100)
    if len(items) < 2:
        raise HTTPException(400, "Necesitas al menos 2 prendas analizadas para crear outfits")
    doc = {"id": str(uuid.uuid4()), "device_id": dev, "status": "pending", "occasion": body.occasion,
           "style": body.style, "outfits": [], "error": None, "created_at": now_iso()}
    await db.outfit_sets.insert_one(doc.copy())
    spawn(outfits_task(doc["id"], items, body.occasion, body.style))
    return set_out(doc)


@api_router.get("/outfits/latest")
async def latest_outfits(x_device_id: Optional[str] = Header(None)):
    doc = await db.outfit_sets.find_one({"device_id": device(x_device_id)}, {"_id": 0}, sort=[("created_at", -1)])
    return set_out(doc) if doc else None


@api_router.get("/outfits/{set_id}")
async def get_outfits(set_id: str, x_device_id: Optional[str] = Header(None)):
    doc = await db.outfit_sets.find_one({"id": set_id, "device_id": device(x_device_id)}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Outfits no encontrados")
    return set_out(doc)


# ---------------------------------------------------------------- complete the look
def cache_key(query: str, style: str) -> str:
    return re.sub(r"\s+", " ", f"{query} | {style}".lower()).strip()


async def look_task(look_id: str, key: str, query: str, piece_name: str):
    try:
        async with LLM_LOCK:
            cached = await db.search_cache.find_one({"key": key}, {"_id": 0})
            if cached and datetime.fromisoformat(cached["created_at"]) > datetime.now(timezone.utc) - CACHE_TTL:
                result = cached["result"]
            else:
                result = await asyncio.wait_for(ai.search_products(query, piece_name), 150)
                await db.search_cache.update_one({"key": key}, {"$set": {"key": key, "result": result, "created_at": now_iso()}},
                                                 upsert=True)
        await db.looks.update_one({"id": look_id}, {"$set": {"status": "ready", **result}})
    except Exception as exc:
        logger.exception("product search failed")
        await db.looks.update_one({"id": look_id}, {"$set": {
            "status": "error", "error": "No pudimos conectar con las tiendas. Prueba los enlaces de búsqueda o reintenta.",
            "products": [], "search_links": ai.store_search_links(query)}})
        _ = exc

def look_out(doc: dict) -> dict:
    return {k: doc.get(k) for k in ("id", "status", "piece", "products", "search_links", "error", "cached")}


@api_router.post("/looks")
async def create_look(body: LookRequest, x_device_id: Optional[str] = Header(None)):
    dev = device(x_device_id)
    oset = await db.outfit_sets.find_one({"id": body.outfit_set_id, "device_id": dev, "status": "ready"}, {"_id": 0})
    if not oset or not (0 <= body.index < len(oset["outfits"])):
        raise HTTPException(404, "Outfit no encontrado")
    piece = oset["outfits"][body.index]["missing_piece"]
    style_word = {"hombre": "hombre", "mujer": "mujer", "unisex": ""}[oset["style"]]
    query = piece["query"] or piece["name"]
    if style_word and style_word not in query.lower():
        query = f"{query} {style_word}"
    key = cache_key(query, oset["style"])
    doc = {"id": str(uuid.uuid4()), "device_id": dev, "piece": {**piece, "query": query}, "status": "pending",
           "products": [], "search_links": ai.store_search_links(query), "error": None, "cached": False,
           "created_at": now_iso()}
    cached = await db.search_cache.find_one({"key": key}, {"_id": 0})
    if cached and datetime.fromisoformat(cached["created_at"]) > datetime.now(timezone.utc) - CACHE_TTL:
        doc.update(status="ready", cached=True, **cached["result"])
        await db.looks.insert_one(doc.copy())
    else:
        await db.looks.insert_one(doc.copy())
        spawn(look_task(doc["id"], key, query, piece["name"]))
    return look_out(doc)


@api_router.get("/looks/{look_id}")
async def get_look(look_id: str, x_device_id: Optional[str] = Header(None)):
    doc = await db.looks.find_one({"id": look_id, "device_id": device(x_device_id)}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Búsqueda no encontrada")
    return look_out(doc)


app.include_router(api_router)

app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.on_event("startup")
async def start_index_build():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    # garments left mid-analysis by a restart
    await db.garments.update_many({"status": "analyzing"}, {"$set": {"status": "error", "error": "Análisis interrumpido. Reintenta."}})
    await db.outfit_sets.update_many({"status": "pending"}, {"$set": {"status": "error", "error": "Generación interrumpida. Reintenta."}})
    await db.looks.update_many({"status": "pending"}, {"$set": {"status": "error", "error": "Búsqueda interrumpida. Reintenta."}})


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
