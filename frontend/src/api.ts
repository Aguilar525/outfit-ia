import { storage } from "@/src/utils/storage";

export const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

export type Tags = {
  tipo: string;
  color: string;
  estilo: string;
  ajuste: string;
  temporada: string;
  formalidad: string;
};

export type Garment = {
  id: string;
  status: "analyzing" | "ready" | "error";
  tags: Tags;
  is_garment: boolean;
  error: string | null;
  created_at: string;
};

export type Outfit = {
  name: string;
  item_ids: string[];
  reason: string;
  missing_piece: { name: string; why: string; query: string };
  weather_note?: string | null;
};

export type Weather = {
  place: string;
  temp_now: number;
  temp_max: number;
  temp_min: number;
  rain_prob: number;
  description: string;
};

export type LocationInput = { lat: number; lon: number } | { city: string };

export type OutfitSet = {
  id: string;
  status: "pending" | "ready" | "error";
  occasion: string;
  style: string;
  outfits: Outfit[];
  error: string | null;
  weather: Weather | null;
};

export type StylePiece = { slot: string; owned_id: string | null; name: string; query: string };
export type StyleOutfit = { name: string; explanation: string; pieces: StylePiece[]; weather_note?: string | null };
export type StyleSet = {
  id: string;
  status: "pending" | "ready" | "error";
  target: string;
  gender: string;
  budget: string | null;
  occasion: string | null;
  outfits: StyleOutfit[];
  error: string | null;
  weather: Weather | null;
};

export type Favorite = {
  id: string;
  kind: "wardrobe" | "style";
  source_key: string;
  outfit: Outfit | StyleOutfit;
  context: { style?: string; gender?: string; budget?: string | null; label?: string };
  created_at: string;
};

export type Product = { name: string; store: string; price: string | null; url: string; image: string | null };
export type Look = {
  id: string;
  status: "pending" | "ready" | "error";
  piece: { name: string; why: string; query: string };
  products: Product[];
  search_links: { store: string; url: string }[];
  error: string | null;
  cached: boolean;
};

let deviceId: string | null = null;

export async function getDeviceId(): Promise<string> {
  if (deviceId) return deviceId;
  let id = await storage.getItem<string | null>("device_id", null);
  if (!id) {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    await storage.setItem("device_id", id);
  }
  deviceId = id;
  return id;
}

export function imageUrl(garmentId: string): string {
  return `${BACKEND_URL}/api/garments/${garmentId}/image?d=${deviceId ?? ""}`;
}

async function parse<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = body && typeof body.detail === "string" ? body.detail : null;
    throw new Error(detail ?? "Algo salió mal. Revisa tu conexión e inténtalo de nuevo.");
  }
  return body as T;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const id = await getDeviceId();
  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}/api${path}`, {
      method: init.method ?? "GET",
      headers: { "X-Device-Id": id, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new Error("Sin conexión. Comprueba tu internet e inténtalo de nuevo.");
  }
  return parse<T>(res);
}

export async function parseUpload(res: Response): Promise<Garment> {
  return parse<Garment>(res);
}
