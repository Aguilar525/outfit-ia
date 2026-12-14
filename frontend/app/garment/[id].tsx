import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Garment, imageUrl, Tags } from "@/src/api";
import { Button, Chip, goBack, StateBox } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const FIELDS: { key: keyof Tags; label: string; options: string[] }[] = [
  { key: "tipo", label: "Tipo de prenda", options: ["camiseta", "camisa", "jersey", "sudadera", "chaqueta", "abrigo", "blazer", "vaqueros", "pantalón", "falda", "vestido", "shorts", "zapatillas", "zapatos", "botas", "bolso"] },
  { key: "color", label: "Color principal", options: ["negro", "blanco", "gris", "azul", "beige", "marrón", "verde", "rojo", "rosa", "amarillo", "multicolor"] },
  { key: "estilo", label: "Estilo", options: ["casual", "formal", "deportivo", "elegante", "urbano", "bohemio", "minimalista", "clásico"] },
  { key: "ajuste", label: "Ajuste", options: ["ajustado", "regular", "holgado", "oversize"] },
  { key: "temporada", label: "Temporada", options: ["primavera", "verano", "otoño", "invierno", "todo el año"] },
  { key: "formalidad", label: "Formalidad", options: ["informal", "semiformal", "formal"] },
];

export default function GarmentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const [tags, setTags] = useState<Tags | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const q = useQuery({
    queryKey: ["garment", id],
    queryFn: () => api<Garment>(`/garments/${id}`),
    refetchInterval: (query) => (query.state.data?.status === "analyzing" ? 2500 : false),
  });

  useEffect(() => {
    if (q.data && q.data.status !== "analyzing" && !tags) setTags(q.data.tags);
  }, [q.data, tags]);

  async function run(fn: () => Promise<unknown>, close = true) {
    setSaving(true);
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["garments"] });
      if (close) goBack(router, "/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  const close = (
    <Pressable testID="garment-close-button" onPress={() => goBack(router, "/")} style={[styles.close, { top: insets.top + spacing.sm }]} accessibilityLabel="Cerrar">
      <Ionicons name="close" size={22} color={colors.onSurface} />
    </Pressable>
  );

  if (q.isLoading) return <View style={styles.root}><StateBox testID="garment-loading" loading title="Cargando prenda..." />{close}</View>;
  if (q.isError || !q.data)
    return (
      <View style={[styles.root, { justifyContent: "center" }]}>
        <StateBox testID="garment-error" icon="alert-circle-outline" title="Error al cargar detalles" message={(q.error as Error)?.message}>
          <Button testID="garment-retry-button" label="Reintentar" variant="outline" onPress={() => q.refetch()} />
        </StateBox>
        {close}
      </View>
    );

  const g = q.data;
  return (
    <View style={styles.root}>
      <KeyboardAwareScrollView bottomOffset={spacing.xl} contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}>
        <Image source={{ uri: imageUrl(g.id) }} style={styles.img} contentFit="contain" testID="garment-image" />
        <View style={styles.content}>
          <Text style={styles.title}>Etiquetas de la prenda</Text>
          {g.status === "analyzing" ? (
            <StateBox testID="garment-analyzing" loading title="La IA está analizando esta prenda..." />
          ) : (
            <>
              <Text style={styles.hint}>
                {g.status === "error"
                  ? g.error ?? "No pudimos analizar esta foto. Rellena las etiquetas o reintenta."
                  : !g.is_garment
                    ? "La IA no está segura de que sea ropa. Revisa las etiquetas."
                    : "Detectadas por IA. Corrige lo que no esté bien."}
              </Text>
              {tags &&
                FIELDS.map((f) => (
                  <View key={f.key} style={styles.field}>
                    <Text style={styles.label}>{f.label}</Text>
                    <TextInput
                      testID={`tag-input-${f.key}`}
                      value={tags[f.key]}
                      onChangeText={(t) => setTags({ ...tags, [f.key]: t })}
                      placeholder={`Escribe ${f.label.toLowerCase()}`}
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                      autoCapitalize="none"
                    />
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} keyboardShouldPersistTaps="handled">
                      {f.options.map((o) => (
                        <Chip key={o} testID={`tag-option-${f.key}-${o}`} label={o} selected={tags[f.key] === o} onPress={() => setTags({ ...tags, [f.key]: o })} />
                      ))}
                    </ScrollView>
                  </View>
                ))}
            </>
          )}
          {error ? <Text style={styles.error} testID="garment-save-error">{error}</Text> : null}
          <View style={styles.actions}>
            {g.status !== "analyzing" ? (
              <Button
                testID="garment-save-button"
                label="Guardar"
                loading={saving}
                disabled={!tags?.tipo.trim()}
                onPress={() => run(() => api(`/garments/${g.id}`, { method: "PATCH", body: { tags } }))}
              />
            ) : null}
            {g.status !== "analyzing" ? (
              <Button
                testID="garment-reanalyze-button"
                label="Volver a analizar"
                icon="refresh"
                variant="outline"
                disabled={saving}
                onPress={() => run(async () => { await api(`/garments/${g.id}/reanalyze`, { method: "POST" }); setTags(null); await q.refetch(); }, false)}
              />
            ) : null}
            {confirmDelete ? (
              <View style={styles.confirm} testID="garment-delete-confirm">
                <Text style={styles.confirmText}>¿Eliminar esta prenda del armario?</Text>
                <View style={styles.row}>
                  <Button testID="garment-delete-cancel-button" label="Cancelar" variant="outline" style={{ flex: 1 }} onPress={() => setConfirmDelete(false)} />
                  <Button testID="garment-delete-confirm-button" label="Eliminar" variant="danger" style={{ flex: 1 }} loading={saving} onPress={() => run(() => api(`/garments/${g.id}`, { method: "DELETE" }))} />
                </View>
              </View>
            ) : (
              <Button testID="garment-delete-button" label="Eliminar prenda" icon="trash-outline" variant="danger" onPress={() => setConfirmDelete(true)} />
            )}
          </View>
        </View>
      </KeyboardAwareScrollView>
      {close}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  img: { width: "100%", height: 300, backgroundColor: c.surfaceTertiary },
  close: {
    position: "absolute",
    right: spacing.lg,
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  content: { padding: spacing.lg, gap: spacing.md },
  title: { fontSize: font.xxl, fontWeight: "500", color: c.onSurface },
  hint: { fontSize: font.base, color: c.muted, lineHeight: 20 },
  field: { gap: spacing.sm, backgroundColor: c.surfaceSecondary, borderRadius: radius.md, padding: spacing.md },
  label: { fontSize: font.sm, color: c.muted, fontWeight: "500", textTransform: "uppercase", letterSpacing: 0.5 },
  input: {
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: c.surfaceTertiary,
    paddingHorizontal: spacing.md,
    fontSize: font.lg,
    color: c.onSurface,
  },
  chipRow: { gap: spacing.sm, paddingVertical: 2 },
  error: { color: c.error, fontSize: font.base },
  actions: { gap: spacing.md, marginTop: spacing.sm },
  confirm: { gap: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceSecondary },
  confirmText: { fontSize: font.base, color: c.onSurface },
  row: { flexDirection: "row", gap: spacing.md },
}));
