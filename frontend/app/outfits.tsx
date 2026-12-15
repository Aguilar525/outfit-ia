import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Garment, LocationInput, OutfitSet } from "@/src/api";
import { WeatherPanel } from "@/src/components/weather-panel";
import { useFavorites } from "@/src/favorites";
import { Button, Chip, goBack, StateBox } from "@/src/components/ui";
import { OutfitCard } from "@/src/components/outfit-card";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

const OCCASIONS = [
  { key: "casual", label: "Casual" },
  { key: "trabajo", label: "Trabajo" },
  { key: "cita", label: "Cita" },
  { key: "noche", label: "Salir de noche" },
];
const STYLES = [
  { key: "hombre", label: "Hombre" },
  { key: "mujer", label: "Mujer" },
  { key: "unisex", label: "Unisex" },
];

export default function Outfits() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [occasion, setOccasion] = useState("casual");
  const [style, setStyle] = useState("unisex");
  const [setId, setSetId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [weatherState, setWeatherState] = useState<{ enabled: boolean; loc: LocationInput | null; place: string | null }>({ enabled: false, loc: null, place: null });
  const loc = weatherState.loc;
  const favs = useFavorites();

  const garments = useQuery({ queryKey: ["garments"], queryFn: () => api<Garment[]>("/garments") });
  const latest = useQuery({ queryKey: ["outfits-latest"], queryFn: () => api<OutfitSet | null>("/outfits/latest") });

  useEffect(() => {
    if (latest.data && !setId) {
      setSetId(latest.data.id);
      setOccasion(latest.data.occasion);
      setStyle(latest.data.style);
    }
  }, [latest.data, setId]);

  const set = useQuery({
    queryKey: ["outfits", setId],
    queryFn: () => api<OutfitSet>(`/outfits/${setId}`),
    enabled: !!setId,
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 2500 : false),
  });

  const byId = Object.fromEntries((garments.data ?? []).map((g) => [g.id, g]));
  const ready = (garments.data ?? []).filter((g) => g.status === "ready").length;
  const pending = starting || set.data?.status === "pending";

  async function generate() {
    setStarting(true);
    setStartError(null);
    try {
      const s = await api<OutfitSet>("/outfits", { method: "POST", body: { occasion, style, use_weather: !!loc, ...(loc ?? {}) } });
      setSetId(s.id);
    } catch (e) {
      setStartError(e instanceof Error ? e.message : "Error al generar outfits");
    } finally {
      setStarting(false);
    }
  }

  let results;
  if (garments.isSuccess && ready < 2) {
    results = (
      <StateBox testID="outfits-not-enough" icon="shirt-outline" title="No tienes suficientes prendas para crear un outfit" message="Sube y analiza al menos 2 prendas (mejor 5-10).">
        <Button testID="go-wardrobe-button" label="Ir al armario" variant="outline" onPress={() => goBack(router, "/")} />
      </StateBox>
    );
  } else if (pending) {
    results = <StateBox testID="outfits-loading" loading title="Creando tus mejores looks..." message="La IA está combinando tus prendas. Tarda unos segundos." />;
  } else if (startError || set.data?.status === "error" || set.isError) {
    results = (
      <StateBox testID="outfits-error" icon="alert-circle-outline" title="Error al generar outfits" message={startError ?? set.data?.error ?? "Inténtalo de nuevo."}>
        <Button testID="outfits-retry-button" label="Reintentar" variant="outline" onPress={generate} />
      </StateBox>
    );
  } else if (set.data?.status === "ready") {
    const stale = set.data.occasion !== occasion || set.data.style !== style || (set.data.weather?.place ?? null) !== weatherState.place;
    results = (
      <View style={{ gap: spacing.lg }}>
        {favs.error ? <Text style={styles.stale} testID="fav-error">{favs.error}</Text> : null}
        {set.data.weather ? (
          <Text style={styles.weatherUsed} testID="outfits-weather-used">
            Adaptados al tiempo: {set.data.weather.temp_min}°–{set.data.weather.temp_max}°, {set.data.weather.description} ({set.data.weather.place})
          </Text>
        ) : null}
        {stale ? <Text style={styles.stale} testID="outfits-stale-hint">Has cambiado las preferencias. Pulsa “Generar outfits” para actualizar.</Text> : null}
        {set.data.outfits.map((o, i) => (
          <OutfitCard
            key={i}
            index={i}
            outfit={o}
            garments={byId}
            saved={favs.isSaved(`${set.data!.id}:${i}`)}
            favBusy={favs.toggle.isPending}
            onToggleFav={() =>
              favs.toggle.mutate({
                kind: "wardrobe",
                source_key: `${set.data!.id}:${i}`,
                outfit: o,
                context: { style: set.data!.style, label: `${OCCASIONS.find((x) => x.key === set.data!.occasion)?.label ?? ""} · ${STYLES.find((x) => x.key === set.data!.style)?.label ?? ""}` },
              })
            }
            onComplete={() =>
              router.push({ pathname: "/look", params: { name: o.missing_piece.name, why: o.missing_piece.why, query: o.missing_piece.query, style: set.data!.style } })
            }
          />
        ))}
      </View>
    );
  } else if (!latest.isLoading) {
    results = <StateBox testID="outfits-intro" icon="sparkles-outline" title="Elige ocasión y estilo" message="Crearemos 3 outfits usando solo la ropa de tu armario." />;
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="outfits-back-button" onPress={() => goBack(router, "/")} style={styles.back} accessibilityLabel="Volver">
          <Ionicons name="chevron-back" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>Outfits</Text>
      </View>
      <View style={styles.controls}>
        <Text style={styles.label}>Ocasión</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipRow}>
          {OCCASIONS.map((o) => (
            <Chip key={o.key} testID={`occasion-chip-${o.key}`} label={o.label} selected={occasion === o.key} onPress={() => setOccasion(o.key)} />
          ))}
        </ScrollView>
        <Text style={styles.label}>Estilo</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipRow}>
          {STYLES.map((o) => (
            <Chip key={o.key} testID={`style-chip-${o.key}`} label={o.label} selected={style === o.key} onPress={() => setStyle(o.key)} />
          ))}
        </ScrollView>
      </View>
      <KeyboardAwareScrollView bottomOffset={spacing.xl} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}>
        {garments.isSuccess && ready >= 2 ? (
          <>
            <WeatherPanel onChange={setWeatherState} />
            {weatherState.enabled && !loc ? (
              <Text style={styles.weatherUsed} testID="weather-missing-hint">Sin ubicación los outfits se crearán sin tener en cuenta el tiempo.</Text>
            ) : null}
            <Button testID="generate-outfits-submit-button" label="Generar outfits" icon="sparkles-outline" loading={pending} disabled={ready < 2} onPress={generate} />
          </>
        ) : null}
        {results}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.sm, paddingBottom: spacing.xs, gap: spacing.xs },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { fontSize: font.xxl, fontWeight: "500", color: c.onSurface },
  controls: { paddingBottom: spacing.md, borderBottomWidth: 0.5, borderBottomColor: c.border, backgroundColor: c.surface },
  label: { fontSize: font.sm, color: c.muted, fontWeight: "500", textTransform: "uppercase", letterSpacing: 0.5, paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  chipScroll: { flexGrow: 0, height: 56 },
  chipRow: { gap: spacing.sm, paddingHorizontal: spacing.lg, alignItems: "center" },
  weatherUsed: { fontSize: font.sm, color: c.muted },
  stale: { fontSize: font.base, color: c.onBrandSecondary, backgroundColor: c.brandSecondary, padding: spacing.md, borderRadius: 12 },
}));
