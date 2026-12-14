import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { api, Look, Product } from "@/src/api";
import { Button, StateBox, tap } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const INITIALS: Record<string, string> = { Zara: "Z", "Pull&Bear": "PB", Bershka: "B", "H&M": "H&M", Mango: "M" };

export type PieceQuery = { name: string; why?: string; query?: string; style?: string; budget?: string | null };

export function openLink(url: string) {
  tap();
  WebBrowser.openBrowserAsync(url).catch(() => {});
}

// Starts a store search for one piece and polls until it is done.
export function useLookSearch(piece: PieceQuery | null) {
  const [lookId, setLookId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const key = piece ? JSON.stringify(piece) : null;

  const start = useCallback(async () => {
    if (!key) return;
    setStartError(null);
    setLookId(null);
    try {
      const p = JSON.parse(key) as PieceQuery;
      const l = await api<Look>("/looks", {
        method: "POST",
        body: { name: p.name, why: p.why ?? "", query: p.query ?? "", style: p.style ?? "unisex", budget: p.budget || null },
      });
      setLookId(l.id);
    } catch (e) {
      setStartError(e instanceof Error ? e.message : "Error al conectar con las tiendas");
    }
  }, [key]);

  useEffect(() => {
    start();
  }, [start]);

  const q = useQuery({
    queryKey: ["look", lookId],
    queryFn: () => api<Look>(`/looks/${lookId}`),
    enabled: !!lookId,
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 3000 : false),
  });
  const error = startError ?? (q.isError ? (q.error as Error).message : null);
  const loading = !!key && !error && (!q.data || q.data.status === "pending");
  return { look: q.data, loading, error, retry: start };
}

export function LookResults({ look, loading, error, retry, prefix, compact }: ReturnType<typeof useLookSearch> & { prefix: string; compact?: boolean }) {
  const styles = useStyles();
  if (error && !look) {
    return (
      <StateBox testID={`${prefix}-error`} icon="cloud-offline-outline" title="Error al conectar con las tiendas" message={error}>
        <Button testID={`${prefix}-retry-button`} label="Reintentar" variant="outline" onPress={retry} />
      </StateBox>
    );
  }
  if (loading || !look) {
    return (
      <StateBox
        testID={`${prefix}-loading`}
        loading
        title="Buscando en tiendas..."
        message={compact ? undefined : "Miramos Zara, Pull&Bear, Bershka, H&M y Mango. Puede tardar hasta un minuto."}
      />
    );
  }
  return (
    <View style={{ gap: compact ? spacing.md : spacing.lg }}>
      {look.status === "error" ? (
        <StateBox testID={`${prefix}-error`} icon="alert-circle-outline" title="Error al conectar con las tiendas" message={look.error ?? undefined}>
          <Button testID={`${prefix}-retry-button`} label="Reintentar" variant="outline" onPress={retry} />
        </StateBox>
      ) : look.products.length === 0 ? (
        <StateBox
          testID={`${prefix}-empty`}
          icon="search-outline"
          title="No encontramos productos exactos"
          message="Las tiendas no devolvieron resultados fiables. Usa los enlaces de búsqueda."
        />
      ) : (
        <View style={{ gap: spacing.md }}>
          <View style={styles.sectionRow}>
            <Text style={styles.section}>Productos encontrados</Text>
            {look.cached ? <Text style={styles.cached} testID={`${prefix}-cached-badge`}>Guardado</Text> : null}
          </View>
          {look.products.map((p, i) => (
            <ProductCard key={p.url} p={p} testID={`${prefix}-product-${i}`} />
          ))}
          <Text style={styles.note}>Precio y disponibilidad según los resultados de búsqueda; confírmalos en la tienda.</Text>
        </View>
      )}
      <StoreLinks links={look.search_links} prefix={prefix} />
    </View>
  );
}

function StoreLinks({ links, prefix }: { links: Look["search_links"]; prefix: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={styles.section}>Buscar en cada tienda</Text>
      <View style={styles.links}>
        {links.map((l) => (
          <Pressable key={l.store} testID={`${prefix}-store-link-${l.store}`} onPress={() => openLink(l.url)} style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]}>
            <Text style={styles.linkText}>{l.store}</Text>
            <Ionicons name="open-outline" size={14} color={colors.onSurfaceTertiary} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function ProductCard({ p, testID }: { p: Product; testID: string }) {
  const styles = useStyles();
  return (
    <View style={styles.product} testID={testID}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{INITIALS[p.store] ?? p.store[0]}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.store} testID={`${testID}-store`}>{p.store}</Text>
        <Text style={styles.pname} numberOfLines={2} testID={`${testID}-name`}>{p.name}</Text>
        <Text style={p.price ? styles.price : styles.noPrice} testID={`${testID}-price`}>{p.price ?? "Ver precio en tienda"}</Text>
        <Button testID={`${testID}-link-button`} label="Ver en tienda" variant="outline" icon="open-outline" style={styles.linkBtn} onPress={() => openLink(p.url)} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  section: { fontSize: font.lg, color: c.onSurface, fontWeight: "500" },
  cached: { fontSize: font.sm, color: c.onBrandSecondary, backgroundColor: c.brandSecondary, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, overflow: "hidden" },
  product: { flexDirection: "row", gap: spacing.md, backgroundColor: c.surfaceSecondary, borderRadius: radius.md, padding: spacing.md, borderWidth: 0.5, borderColor: c.border },
  avatar: { width: 64, height: 64, borderRadius: radius.md, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: font.lg, color: c.onBrandTertiary, fontWeight: "500" },
  store: { fontSize: font.sm, color: c.muted, fontWeight: "500", textTransform: "uppercase", letterSpacing: 0.5 },
  pname: { fontSize: font.base, color: c.onSurface, fontWeight: "500", lineHeight: 20 },
  price: { fontSize: font.lg, color: c.onSurface, fontWeight: "500" },
  noPrice: { fontSize: font.sm, color: c.muted },
  linkBtn: { minHeight: 44, marginTop: spacing.sm, alignSelf: "flex-start" },
  note: { fontSize: font.sm, color: c.muted, lineHeight: 18 },
  links: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    height: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
  },
  linkText: { fontSize: font.base, color: c.onSurfaceTertiary },
}));
