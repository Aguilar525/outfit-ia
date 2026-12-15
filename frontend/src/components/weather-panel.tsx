import Ionicons from "@react-native-vector-icons/ionicons";
import * as Location from "expo-location";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, Switch, Text, TextInput, View } from "react-native";

import { api, LocationInput, Weather } from "@/src/api";
import { Button, tap } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

type Perm = "unknown" | "ask" | "denied" | "blocked" | "granted";

// Today's weather for outfit suggestions. Reports the chosen location (or null when off) to the parent.
export function WeatherPanel({ onChange }: { onChange: (state: { enabled: boolean; loc: LocationInput | null; place: string | null }) => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [enabled, setEnabled] = useState(true);
  const [perm, setPerm] = useState<Perm>("unknown");
  const [loc, setLoc] = useState<LocationInput | null>(null);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cityMode, setCityMode] = useState(false);
  const [cityText, setCityText] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(async (l: LocationInput) => {
    setLoading(true);
    setError(null);
    try {
      const qs = "city" in l ? `city=${encodeURIComponent(l.city)}` : `lat=${l.lat}&lon=${l.lon}`;
      const w = await api<Weather>(`/weather?${qs}`);
      setWeather(w);
      setLoc(l);
      setEditing(false);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos consultar el tiempo");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  const locateWithGps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await storage.removeItem("weather_city");
      await load({ lat: Math.round(pos.coords.latitude * 100) / 100, lon: Math.round(pos.coords.longitude * 100) / 100 });
    } catch {
      setLoading(false);
      setError("No pudimos obtener tu ubicación. Escribe tu ciudad.");
      setCityMode(true);
    }
  }, [load]);

  // initial: saved preference, saved city, or current permission state
  useEffect(() => {
    (async () => {
      const on = await storage.getItem<boolean>("weather_on", true);
      setEnabled(on !== false);
      const city = await storage.getItem<string | null>("weather_city", null);
      if (city) {
        setCityText(city);
        setCityMode(true);
        if (on !== false) load({ city });
        return;
      }
      try {
        const p = await Location.getForegroundPermissionsAsync();
        if (p.granted) {
          setPerm("granted");
          if (on !== false) locateWithGps();
        } else setPerm(!p.canAskAgain ? "blocked" : p.status === "denied" ? "denied" : "ask");
      } catch {
        setPerm("ask");
      }
    })();
  }, [load, locateWithGps]);

  useEffect(() => {
    onChange({ enabled, loc: enabled ? loc : null, place: enabled && loc ? weather?.place ?? null : null });
  }, [enabled, loc, weather, onChange]);

  async function requestPermission() {
    const p = await Location.requestForegroundPermissionsAsync();
    if (p.granted) {
      setPerm("granted");
      locateWithGps();
    } else setPerm(p.canAskAgain ? "denied" : "blocked");
  }

  async function saveCity() {
    const city = cityText.trim();
    if (!city) return;
    if (await load({ city })) await storage.setItem("weather_city", city);
  }

  function toggle(v: boolean) {
    tap();
    setEnabled(v);
    storage.setItem("weather_on", v);
  }

  let body = null;
  if (enabled) {
    if (loading) {
      body = (
        <View style={styles.row} testID="weather-loading">
          <ActivityIndicator color={colors.brandPrimary} />
          <Text style={styles.muted}>Consultando el tiempo...</Text>
        </View>
      );
    } else if (weather && loc && !editing) {
      body = (
        <View style={styles.row} testID="weather-summary">
          <Ionicons name={weather.rain_prob >= 40 ? "rainy-outline" : weather.temp_max >= 22 ? "sunny-outline" : "partly-sunny-outline"} size={28} color={colors.onBrandTertiary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.wMain}>{weather.temp_min}° – {weather.temp_max}° · {weather.description}</Text>
            <Text style={styles.muted}>{weather.place} · lluvia {weather.rain_prob}%</Text>
          </View>
          <Pressable testID="weather-change-location-button" onPress={() => { setEditing(true); setCityMode(true); }} style={styles.link}>
            <Text style={styles.linkText}>Cambiar</Text>
          </Pressable>
        </View>
      );
    } else if (cityMode || perm === "blocked") {
      body = (
        <View style={{ gap: spacing.sm }}>
          {perm === "blocked" && !cityText ? (
            <Text style={styles.muted}>El permiso de ubicación está desactivado. Actívalo en ajustes o escribe tu ciudad.</Text>
          ) : null}
          <View style={styles.row}>
            <TextInput
              testID="weather-city-input"
              value={cityText}
              onChangeText={setCityText}
              placeholder="Tu ciudad, p. ej. Madrid"
              placeholderTextColor={colors.muted}
              style={styles.input}
              returnKeyType="search"
              onSubmitEditing={saveCity}
            />
            <Button testID="weather-city-submit-button" label="OK" onPress={saveCity} disabled={!cityText.trim()} style={{ paddingHorizontal: spacing.lg }} />
          </View>
          {editing && weather ? (
            <Pressable testID="weather-cancel-change-button" onPress={() => setEditing(false)} style={styles.link}>
              <Text style={styles.linkText}>Cancelar</Text>
            </Pressable>
          ) : null}
          {perm === "blocked" ? (
            <Button testID="weather-open-settings-button" label="Abrir ajustes" variant="outline" onPress={() => Linking.openSettings()} />
          ) : perm !== "granted" ? (
            <Pressable testID="weather-use-location-button" onPress={requestPermission} style={styles.link}>
              <Text style={styles.linkText}>Usar mi ubicación</Text>
            </Pressable>
          ) : (
            <Pressable testID="weather-use-location-button" onPress={locateWithGps} style={styles.link}>
              <Text style={styles.linkText}>Usar mi ubicación</Text>
            </Pressable>
          )}
        </View>
      );
    } else {
      body = (
        <View style={{ gap: spacing.sm }} testID="weather-permission-intro">
          <Text style={styles.muted}>
            {perm === "denied"
              ? "Sin tu ubicación no sabemos qué tiempo hace. Puedes permitirla o escribir tu ciudad."
              : "Usamos tu ubicación solo para consultar el tiempo de hoy y adaptar los outfits."}
          </Text>
          <View style={styles.row}>
            <Button testID="weather-allow-location-button" label={perm === "denied" ? "Reintentar" : "Mi ubicación"} icon="location-outline" onPress={perm === "granted" ? locateWithGps : requestPermission} style={{ flex: 1 }} />
            <Button testID="weather-type-city-button" label="Escribir ciudad" variant="outline" onPress={() => setCityMode(true)} style={{ flex: 1 }} />
          </View>
        </View>
      );
    }
  }

  return (
    <View style={styles.card} testID="weather-panel">
      <View style={styles.row}>
        <Ionicons name="partly-sunny-outline" size={20} color={colors.onBrandTertiary} />
        <Text style={styles.title}>Según el tiempo de hoy</Text>
        <Switch
          testID="weather-toggle"
          value={enabled}
          onValueChange={toggle}
          trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
          thumbColor={colors.surfaceSecondary}
        />
      </View>
      {body}
      {enabled && error ? <Text style={styles.error} testID="weather-error">{error}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.brandTertiary, borderRadius: radius.md, padding: spacing.md, gap: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  title: { flex: 1, fontSize: font.base, color: c.onBrandTertiary, fontWeight: "500" },
  wMain: { fontSize: font.lg, color: c.onBrandTertiary, fontWeight: "500" },
  muted: { fontSize: font.sm, color: c.onBrandSecondary, lineHeight: 18, flexShrink: 1 },
  input: {
    flex: 1,
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: spacing.md,
    fontSize: font.lg,
    color: c.onSurface,
  },
  link: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.xs },
  linkText: { fontSize: font.base, color: c.onBrandTertiary, fontWeight: "500", textDecorationLine: "underline" },
  error: { fontSize: font.sm, color: c.error },
}));
