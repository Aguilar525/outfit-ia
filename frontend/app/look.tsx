import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Look, Product } from "@/src/api";
import { Button, goBack, StateBox, tap } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const INITIALS: Record<string, string> = { Zara: "Z", "Pull&Bear": "PB", Bershka: "B", "H&M": "H&M", Mango: "M" };

function open(url: string) {
  tap();
  WebBrowser.openBrowserAsync(url).catch(() => {});
}

export default function CompleteLook() {
  const { setId, index } = useLocalSearchParams<{ setId: string; index: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [lookId, setLookId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const start = useCallback(async () => {
    setStartError(null);
    setLookId(null);
    try {
      const l = await api<Look>("/looks", { method: "POST", body: { outfit_set_id: setId, index: Number(index) } });
      setLookId(l.id);
    } catch (e) {
      setStartError(e instanceof Error ? e.message : "Error al conectar con las tiendas");
    }
  }, [setId, index]);

  useEffect(() => {
    start();
  }, [start]);

  const q = useQuery({
    queryKey: ["look", lookId],
    queryFn: () => api<Look>(`/looks/${lookId}`),
    enabled: !!lookId,
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 3000 : false),
  });
  const look = q.data;
  const fetchError = q.isError ? (q.error as Error).message : null;
  const loading = !startError && !fetchError && (!look || look.status === "pending");

  let content;
  if (startError || fetchError) {
    content = (
      <StateBox testID="look-error" icon="cloud-offline-outline" title="Error al conectar con las tiendas" message={startError ?? fetchError ?? undefined}>
        <Button testID="look-retry-button" label="Reintentar" variant="outline" onPress={start} />
      </StateBox>
    );
  } else if (loading) {
    content = (
      <StateBox
        testID="look-loading"
        loading
        title="Buscando en tiendas..."
        message="Miramos Zara, Pull&Bear, Bershka, H&M y Mango. Puede tardar hasta un minuto."
      />
    );
  } else if (look) {
    content = (
      <View style={{ gap: spacing.lg }}>
        {look.status === "error" ? (
          <StateBox testID="look-error" icon="alert-circle-outline" title="Error al conectar con las tiendas" message={look.error ?? undefined}>
            <Button testID="look-retry-button" label="Reintentar" variant="outline" onPress={start} />
          </StateBox>
        ) : look.products.length === 0 ? (
          <StateBox
            testID="look-empty"
            icon="search-outline"
            title="No encontramos productos exactos"
            message="Las tiendas no devolvieron resultados fiables. Usa los enlaces de búsqueda de abajo."
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            <View style={styles.sectionRow}>
              <Text style={styles.section}>Productos encontrados</Text>
              {look.cached ? <Text style={styles.cached} testID="look-cached-badge">Guardado</Text> : null}
            </View>
            {look.products.map((p, i) => (
              <ProductCard key={p.url} p={p} i={i} />
            ))}
            <Text style={styles.note}>Precio y disponibilidad según los resultados de búsqueda; confírmalos en la tienda.</Text>
          </View>
        )}
        <View style={{ gap: spacing.sm }}>
          <Text style={styles.section}>Buscar en cada tienda</Text>
          <View style={styles.links}>
            {look.search_links.map((l) => (
              <Pressable key={l.store} testID={`store-search-link-${l.store}`} onPress={() => open(l.url)} style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]}>
                <Text style={styles.linkText}>{l.store}</Text>
                <Ionicons name="open-outline" size={14} color={colors.onSurfaceTertiary} />
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="look-back-button" onPress={() => goBack(router, "/outfits")} style={styles.back} accessibilityLabel="Volver">
          <Ionicons name="chevron-back" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>Completa el look</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}>
        {look?.piece ? (
          <View style={styles.piece} testID="look-missing-piece">
            <Text style={styles.pieceKicker}>Falta</Text>
            <Text style={styles.pieceName}>{look.piece.name}</Text>
            {look.piece.why ? <Text style={styles.pieceWhy}>{look.piece.why}</Text> : null}
          </View>
        ) : null}
        {content}
        {!loading ? <Button testID="look-back-to-outfits-button" label="Volver a outfits" variant="outline" onPress={() => goBack(router, "/outfits")} /> : null}
      </ScrollView>
    </View>
  );
}

function ProductCard({ p, i }: { p: Product; i: number }) {
  const styles = useStyles();
  return (
    <View style={styles.product} testID={`product-card-${i}`}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{INITIALS[p.store] ?? p.store[0]}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.store} testID={`product-store-${i}`}>{p.store}</Text>
        <Text style={styles.pname} numberOfLines={2} testID={`product-name-${i}`}>{p.name}</Text>
        <Text style={p.price ? styles.price : styles.noPrice} testID={`product-price-${i}`}>{p.price ?? "Ver precio en tienda"}</Text>
        <Button testID={`product-link-button-${i}`} label="Ver en tienda" variant="outline" icon="open-outline" style={styles.linkBtn} onPress={() => open(p.url)} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.sm, paddingBottom: spacing.xs, gap: spacing.xs },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { fontSize: font.xxl, fontWeight: "500", color: c.onSurface },
  piece: { backgroundColor: c.brandTertiary, borderRadius: radius.md, padding: spacing.lg, gap: 2 },
  pieceKicker: { fontSize: font.sm, color: c.brandPrimary, fontWeight: "500", textTransform: "uppercase", letterSpacing: 0.5 },
  pieceName: { fontSize: font.xl, color: c.onBrandTertiary, fontWeight: "500", textTransform: "capitalize" },
  pieceWhy: { fontSize: font.base, color: c.onBrandSecondary, lineHeight: 20, marginTop: spacing.xs },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  section: { fontSize: font.lg, color: c.onSurface, fontWeight: "500" },
  cached: { fontSize: font.sm, color: c.onBrandSecondary, backgroundColor: c.brandSecondary, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, overflow: "hidden" },
  product: { flexDirection: "row", gap: spacing.md, backgroundColor: c.surfaceSecondary, borderRadius: radius.md, padding: spacing.md },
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
