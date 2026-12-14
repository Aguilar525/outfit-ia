import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, Favorite } from "@/src/api";

export function useFavorites() {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["favorites"], queryFn: () => api<Favorite[]>("/favorites") });
  const byKey = Object.fromEntries((q.data ?? []).map((f) => [f.source_key, f]));

  const toggle = useMutation({
    mutationFn: async (input: Omit<Favorite, "id" | "created_at">) => {
      const existing = byKey[input.source_key];
      if (existing) await api(`/favorites/${existing.id}`, { method: "DELETE" });
      else await api("/favorites", { method: "POST", body: input });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["favorites"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "No se pudo guardar el favorito"),
    onMutate: () => setError(null),
  });

  return { list: q.data ?? [], query: q, isSaved: (key: string) => !!byKey[key], toggle, error };
}
