import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Garment, LocationInput, StyleSet } from "@/src/api";
import { WeatherPanel } from "@/src/components/weather-panel";
import { StyleOutfitCard } from "@/src/components/style-outfit-card";
import { Button, Chip, goBack, StateBox } from "@/src/components/ui";
import { useFavorites } from "@/src/favorites";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

export const TARGETS = [
  { key: "streetwear", label: "Streetwear" },
  { key: "smart_casual", label: "Smart casual" },
  { key: "minimalista", label: "Minimalista" },
  { key: "old_money", label: "Old money" },
  { key: "deportivo", label: "Deportivo" },
  { key: "clasico_casual", label: "Casual clásico" },
];
const GENDERS = [
  { key: "hombre", label: "Hombre" },
  { key: "mujer", label: "Mujer" },
  { key: "unisex", label: "Unisex" },
];
const BUDGETS = [
  { key: "", label: "Cualquiera" },
  { key: "bajo", label: "Hasta 30 €" },
  { key: "medio", label: "30–80 €" },
  { key: "alto", label: "Más de 80 €" },
];
const OCCASIONS = [
  { key: "", label: "Cualquiera" },
  { key: "casual", label: "Casual" },
  { key: "trabajo", label: "Trabajo" },
  { key: "cita", label: "Cita" },
  { key: "noche", label: "Salir de noche" },
];

function ChipRow({ label, items, value, onChange, prefix }: { label: string; items: { key: string; label: string }[]; value: string; onChange: (v: string) => void; prefix: string }) {
  const styles = useStyles();
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipRow}>
        {items.map((o) => (
          <Chip key={o.key || "any"} testID={`${prefix}-chip-${o.key || "any"}`} label={o.label} selected={value === o.key} onPress={() => onChange(o.key)} />
        ))}
      </ScrollView>
    </>
  );
}

export default function ChangeStyle() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const favs = useFavorites();
  const [target, setTarget] = useState("smart_casual");
  const [gender, setGender] = useState("unisex");
  const [budget, setBudget] = useState("");
  const [occasion, setOccasion] = useState("");
  const [setId, setSetId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [weatherState, setWeatherState] = useState<{ enabled: boolean; loc: LocationInput | null; place: string | null }>({ enabled: false, loc: null, place: null });

  const garments = useQuery({ queryKey: ["garments"], queryFn: () => api<Garment[]>("/garments") });
  const latest = useQuery({ queryKey: ["style-latest"], queryFn: () => api<StyleSet | null>("/style-outfits/latest") });

  useEffect(() => {
    if (latest.data && !setId) {
      setSetId(latest.data.id);
      setTarget(latest.data.target);
      setGender(latest.data.gender);
      setBudget(latest.data.budget ?? "");
      setOccasion(latest.data.occasion ?? "");
    }
  }, [latest.data, setId]);

  const set = useQuery({
    queryKey: ["style", setId],
    queryFn: () => api<StyleSet>(`/style-outfits/${setId}`),
    enabled: !!setId,
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 2500 : false),
  });

  const byId = Object.fromEntries((garments.data ?? []).map((g) => [g.id, g]));
  const pending = starting || set.data?.status === "pending";
  const owned = (garments.data ?? []).filter((g) => g.status === "ready").length;

  async function generate() {
    setStarting(true);
    setStartError(null);
    try {
      const s = await api<StyleSet>("/style-outfits", {
        method: "POST",
        body: { target, gender, budget: budget || null, occasion: occasion || null, use_weather: !!weatherState.loc, ...(weatherState.loc ?? {}) },
      });
      setSetId(s.id);
    } catch (e) {
      setStartError(e instanceof Error ? e.message : "Error al crear tu nuevo estilo");
    } finally {
      setStarting(false);
    }
  }

  let results;
  if (pending) {
    results = <StateBox testID="style-loading" loading title="Diseñando tu nuevo estilo..." message="Creamos 3 looks completos y miramos qué tienes ya en tu armario." />;
  } else if (startError || set.data?.status === "error" || set.isError) {
    results = (
      <StateBox testID="style-error" icon="alert-circle-outline" title="Error al crear los looks" message={startError ?? set.data?.error ?? "Inténtalo de nuevo."}>
        <Button testID="style-retry-button" label="Reintentar" variant="outline" onPress={generate} />
      </StateBox>
    );
  } else if (set.data?.status === "ready") {
    const s = set.data;
    const stale = s.target !== target || s.gender !== gender || (s.budget ?? "") !== budget || (s.occasion ?? "") !== occasion || (s.weather?.place ?? null) !== weatherState.place;
    const label = `${TARGETS.find((t) => t.key === s.target)?.label ?? ""} · ${GENDERS.find((g) => g.key === s.gender)?.label ?? ""}`;
    results = (
      <View style={{ gap: spacing.lg }}>
        {favs.error ? <Text style={styles.stale} testID="fav-error">{favs.error}</Text> : null}
        {s.weather ? (
          <Text style={styles.weatherUsed} testID="style-weather-used">
            Adaptados al tiempo: {s.weather.temp_min}°–{s.weather.temp_max}°, {s.weather.description} ({s.weather.place})
          </Text>
        ) : null}
        {stale ? <Text style={styles.stale} testID="style-stale-hint">Has cambiado las preferencias. Pulsa “Crear mi nuevo estilo” para actualizar.</Text> : null}
        {s.outfits.map((o, i) => (
          <StyleOutfitCard
            key={`${s.id}-${i}`}
            index={i}
            outfit={o}
            garments={byId}
            gender={s.gender}
            budget={s.budget}
            saved={favs.isSaved(`style:${s.id}:${i}`)}
            favBusy={favs.toggle.isPending}
            onToggleFav={() =>
              favs.toggle.mutate({ kind: "style", source_key: `style:${s.id}:${i}`, outfit: o, context: { gender: s.gender, budget: s.budget, label } })
            }
          />
        ))}
      </View>
    );
  } else if (!latest.isLoading) {
    results = (
      <StateBox
        testID="style-intro"
        icon="color-wand-outline"
        title="Elige el estilo que quieres"
        message={owned ? `Reutilizaremos tus ${owned} prendas que encajen y te diremos qué comprar.` : "Aún no has subido ropa: te proponemos looks completos para comprar."}
      />
    );
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="style-back-button" onPress={() => goBack(router, "/")} style={styles.back} accessibilityLabel="Volver">
          <Ionicons name="chevron-back" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>Cambia tu estilo</Text>
      </View>
      <KeyboardAwareScrollView bottomOffset={spacing.xl} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}>
        <View style={styles.controls}>
          <ChipRow label="Estilo objetivo" items={TARGETS} value={target} onChange={setTarget} prefix="target" />
          <ChipRow label="Para" items={GENDERS} value={gender} onChange={setGender} prefix="gender" />
          <ChipRow label="Presupuesto (opcional)" items={BUDGETS} value={budget} onChange={setBudget} prefix="budget" />
          <ChipRow label="Ocasión (opcional)" items={OCCASIONS} value={occasion} onChange={setOccasion} prefix="style-occasion" />
          <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.md }}>
            <WeatherPanel onChange={setWeatherState} />
            {weatherState.enabled && !weatherState.loc ? (
              <Text style={styles.weatherUsed} testID="style-weather-missing-hint">Sin ubicación los looks se crearán sin tener en cuenta el tiempo.</Text>
            ) : null}
            <Button testID="style-generate-button" label="Crear mi nuevo estilo" icon="color-wand-outline" loading={pending} onPress={generate} />
          </View>
        </View>
        <View style={{ padding: spacing.lg }}>{results}</View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.sm, paddingBottom: spacing.xs, gap: spacing.xs },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { fontSize: font.xxl, fontWeight: "500", color: c.onSurface },
  controls: { paddingBottom: spacing.md, borderBottomWidth: 0.5, borderBottomColor: c.border },
  label: { fontSize: font.sm, color: c.muted, fontWeight: "500", textTransform: "uppercase", letterSpacing: 0.5, paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  chipScroll: { flexGrow: 0, height: 56 },
  chipRow: { gap: spacing.sm, paddingHorizontal: spacing.lg, alignItems: "center" },
  weatherUsed: { fontSize: font.sm, color: c.muted },
  stale: { fontSize: font.base, color: c.onBrandSecondary, backgroundColor: c.brandSecondary, padding: spacing.md, borderRadius: 12 },
}));
