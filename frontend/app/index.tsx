import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, BACKEND_URL, getDeviceId, Garment, imageUrl, parseUpload } from "@/src/api";
import { Button, StateBox, tap } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { uploadForm } from "@/src/utils/upload";

const MAX_ITEMS = 20;
const EMPTY_IMG =
  "https://images.unsplash.com/photo-1547587091-d639c1c338b3?crop=entropy&cs=srgb&fm=jpg&q=70&w=800";

type CamState = null | "intro" | "denied" | "blocked";

export default function Wardrobe() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const [sheet, setSheet] = useState(false);
  const [cam, setCam] = useState<CamState>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["garments"],
    queryFn: () => api<Garment[]>("/garments"),
    refetchInterval: (query) => (query.state.data?.some((g) => g.status === "analyzing") ? 2500 : false),
  });
  const garments = q.data ?? [];
  const ready = garments.filter((g) => g.status === "ready").length;
  const analyzing = garments.filter((g) => g.status === "analyzing").length;
  const remaining = MAX_ITEMS - garments.length;

  async function uploadAssets(assets: ImagePicker.ImagePickerAsset[]) {
    setUploadError(null);
    const list = assets.slice(0, Math.max(remaining, 0));
    if (!list.length) return;
    const id = await getDeviceId();
    setProgress({ done: 0, total: list.length });
    let failed = 0;
    let lastMsg = "";
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      try {
        const res = await uploadForm(`${BACKEND_URL}/api/garments`, {
          headers: { "X-Device-Id": id },
          files: { file: { uri: a.uri, name: a.fileName ?? `prenda-${i}.jpg`, mimeType: a.mimeType ?? "image/jpeg" } },
        });
        await parseUpload(res);
      } catch (e) {
        failed++;
        lastMsg = e instanceof Error ? e.message : "";
      }
      setProgress({ done: i + 1, total: list.length });
      qc.invalidateQueries({ queryKey: ["garments"] });
    }
    setProgress(null);
    if (failed) setUploadError(`${failed} foto(s) no se pudieron subir. ${lastMsg}`);
  }

  async function pickGallery() {
    setSheet(false);
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: Math.min(10, remaining),
      quality: 0.7,
    });
    if (!r.canceled) uploadAssets(r.assets);
  }

  async function openCamera() {
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (!r.canceled) uploadAssets(r.assets);
  }

  async function startCamera() {
    setSheet(false);
    const perm = await ImagePicker.getCameraPermissionsAsync();
    if (perm.granted) return openCamera();
    setCam(perm.canAskAgain ? (perm.status === "denied" ? "denied" : "intro") : "blocked");
  }

  async function requestCamera() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (perm.granted) {
      setCam(null);
      return openCamera();
    }
    setCam(perm.canAskAgain ? "denied" : "blocked");
  }

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.title} testID="wardrobe-title">Tu armario</Text>
        <Text style={styles.subtitle} testID="wardrobe-count">
          {garments.length} {garments.length === 1 ? "prenda" : "prendas"} · sube entre 5 y 10 para mejores outfits
        </Text>
      </View>
      <Pressable
        testID="favorites-header-button"
        style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.7 }]}
        onPress={() => {
          tap();
          router.push("/favorites");
        }}
        accessibilityLabel="Favoritos"
      >
        <Ionicons name="heart-outline" size={24} color={colors.onSurface} />
      </Pressable>
      <Pressable
        testID="add-clothes-header-button"
        style={({ pressed }) => [styles.addBtn, pressed && { opacity: 0.7 }]}
        onPress={() => {
          tap();
          setSheet(true);
        }}
        disabled={remaining <= 0 || !!progress}
        accessibilityLabel="Añadir ropa"
      >
        <Ionicons name="add" size={26} color={colors.onBrandPrimary} />
      </Pressable>
    </View>
  );

  let body;
  if (q.isLoading) {
    body = <StateBox testID="wardrobe-loading" loading title="Cargando tu armario..." />;
  } else if (q.isError) {
    body = (
      <StateBox testID="wardrobe-error" icon="cloud-offline-outline" title="No se pudo cargar tu armario" message={(q.error as Error).message}>
        <Button testID="wardrobe-retry-button" label="Reintentar" variant="outline" onPress={() => q.refetch()} />
      </StateBox>
    );
  } else if (!garments.length && !progress) {
    body = (
      <View style={styles.empty} testID="wardrobe-empty">
        <Image source={{ uri: EMPTY_IMG }} style={styles.emptyImg} contentFit="cover" />
        <Text style={styles.emptyTitle}>Sube fotos de tu ropa para empezar</Text>
        <Text style={styles.emptyMsg}>
          Haz fotos de 5 a 10 prendas que tengas. La IA detectará tipo, color, estilo y más, y luego creará outfits para ti.
        </Text>
        <Button testID="empty-add-clothes-button" label="Añadir ropa" icon="camera-outline" onPress={() => setSheet(true)} style={{ alignSelf: "stretch" }} />
        <Button testID="empty-change-style-button" label="Cambiar mi estilo sin subir ropa" icon="color-wand-outline" variant="outline" onPress={() => router.push("/style")} />
      </View>
    );
  } else {
    body = (
      <View style={{ gap: spacing.md }}>
        <Pressable testID="change-style-card" onPress={() => { tap(); router.push("/style"); }} style={({ pressed }) => [styles.styleCard, pressed && { opacity: 0.85 }]}>
          <Ionicons name="color-wand-outline" size={24} color={colors.onBrandTertiary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.styleTitle}>Cambia tu estilo</Text>
            <Text style={styles.styleMsg}>Streetwear, old money, minimalista... Usamos tu ropa y te decimos qué comprar.</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.onBrandSecondary} />
        </Pressable>
      <View style={styles.grid}>
        {garments.map((g) => (
          <GarmentCard key={g.id} g={g} onPress={() => router.push(`/garment/${g.id}`)} />
        ))}
      </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {header}
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + 110 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching && !analyzing} onRefresh={() => { q.refetch(); }} tintColor={colors.brandPrimary} />}
      >
        {progress ? (
          <View style={styles.banner} testID="upload-progress-banner">
            <ActivityIndicator color={colors.onBrandSecondary} />
            <Text style={styles.bannerText}>Subiendo fotos {progress.done}/{progress.total}...</Text>
          </View>
        ) : analyzing ? (
          <View style={styles.banner} testID="analyzing-banner">
            <ActivityIndicator color={colors.onBrandSecondary} />
            <Text style={styles.bannerText}>Analizando {analyzing} prenda(s) con IA...</Text>
          </View>
        ) : null}
        {uploadError ? (
          <Pressable onPress={() => setUploadError(null)} style={styles.errorBanner} testID="upload-error-banner">
            <Ionicons name="alert-circle-outline" size={18} color={colors.error} />
            <Text style={styles.errorText}>{uploadError}</Text>
          </Pressable>
        ) : null}
        {body}
      </ScrollView>

      {garments.length > 0 ? (
        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + spacing.md }]}>
          <BlurView intensity={40} tint="light" style={StyleSheetAbs} />
          <Button
            testID="generate-outfits-button"
            label={ready < 2 ? "Necesitas 2 prendas analizadas" : "Generar outfits"}
            icon="sparkles-outline"
            disabled={ready < 2}
            onPress={() => router.push("/outfits")}
          />
        </View>
      ) : null}

      <Modal visible={sheet} transparent animationType="fade" onRequestClose={() => setSheet(false)}>
        <Pressable style={styles.scrim} onPress={() => setSheet(false)} testID="add-sheet-backdrop" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} testID="add-sheet">
          <View style={styles.handle} />
          <Text style={styles.sheetTitle}>Añadir ropa</Text>
          <Text style={styles.sheetMsg}>Foto de una prenda por imagen, mejor sobre fondo liso. Te quedan {remaining} huecos.</Text>
          <Button testID="add-from-camera-button" label="Hacer foto" icon="camera-outline" onPress={startCamera} />
          <Button testID="add-from-gallery-button" label="Elegir de la galería" icon="images-outline" variant="secondary" onPress={pickGallery} />
        </View>
      </Modal>

      <Modal visible={!!cam} transparent animationType="fade" onRequestClose={() => setCam(null)}>
        <Pressable style={styles.scrim} onPress={() => setCam(null)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} testID="camera-permission-sheet">
          <View style={styles.handle} />
          <Ionicons name="camera-outline" size={32} color={colors.brandPrimary} />
          <Text style={styles.sheetTitle}>
            {cam === "intro" ? "Fotografía tu ropa" : "Necesitamos acceso a la cámara"}
          </Text>
          <Text style={styles.sheetMsg}>
            {cam === "blocked"
              ? "Activa el permiso de cámara en los ajustes para hacer fotos. Mientras tanto puedes elegir fotos de la galería."
              : "Usamos la cámara solo para fotografiar tus prendas y analizarlas."}
          </Text>
          {cam === "blocked" ? (
            <Button testID="camera-open-settings-button" label="Abrir ajustes" onPress={() => { setCam(null); Linking.openSettings(); }} />
          ) : (
            <Button testID="camera-allow-button" label={cam === "denied" ? "Intentar de nuevo" : "Permitir cámara"} onPress={requestCamera} />
          )}
          <Button testID="camera-use-gallery-button" label="Usar la galería" variant="outline" onPress={() => { setCam(null); pickGallery(); }} />
        </View>
      </Modal>
    </View>
  );
}

const StyleSheetAbs = { position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0 };

function GarmentCard({ g, onPress }: { g: Garment; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={`garment-card-${g.id}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
    >
      <View>
        <Image source={{ uri: imageUrl(g.id) }} style={styles.cardImg} contentFit="cover" transition={200} />
        {g.status === "analyzing" ? (
          <View style={styles.overlay}>
            <ActivityIndicator color={colors.onSurfaceInverse} />
            <Text style={styles.overlayText}>Analizando...</Text>
          </View>
        ) : null}
        {g.status === "error" || !g.is_garment ? (
          <View style={styles.badge}>
            <Ionicons name="alert-circle" size={14} color={colors.onWarning} />
            <Text style={styles.badgeText}>{g.status === "error" ? "Revisar" : "¿Es ropa?"}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.cardBody}>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {g.status === "ready" ? g.tags.tipo || "Prenda" : g.status === "error" ? "Toca para editar" : "..."}
        </Text>
        {g.status === "ready" ? (
          <Text style={styles.cardMeta} numberOfLines={1}>
            {[g.tags.color, g.tags.estilo].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: c.surface,
    gap: spacing.md,
  },
  title: { fontSize: 30, fontWeight: "500", color: c.onSurface, letterSpacing: -0.5 },
  subtitle: { fontSize: font.base, color: c.muted, marginTop: 2 },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  styleCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: c.brandTertiary, borderRadius: radius.md, padding: spacing.lg },
  styleTitle: { fontSize: font.lg, color: c.onBrandTertiary, fontWeight: "500" },
  styleMsg: { fontSize: font.sm, color: c.onBrandSecondary, lineHeight: 18, marginTop: 2 },
  addBtn: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  card: {
    width: "48%",
    flexGrow: 1,
    maxWidth: "50%",
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.md,
    overflow: "hidden",
    shadowColor: c.surfaceInverse,
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardImg: { width: "100%", aspectRatio: 0.85, backgroundColor: c.surfaceTertiary },
  overlay: { ...StyleSheetAbs, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center", gap: spacing.sm },
  overlayText: { color: c.onSurfaceInverse, fontSize: font.sm, fontWeight: "500" },
  badge: {
    position: "absolute",
    top: spacing.sm,
    left: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: c.warning,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: { color: c.onWarning, fontSize: font.sm, fontWeight: "500" },
  cardBody: { padding: spacing.md, gap: 2 },
  cardTitle: { fontSize: font.lg, color: c.onSurface, fontWeight: "500", textTransform: "capitalize" },
  cardMeta: { fontSize: font.sm, color: c.muted },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: c.brandSecondary,
    padding: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  bannerText: { color: c.onBrandSecondary, fontSize: font.base, fontWeight: "500" },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: c.surfaceSecondary,
    borderColor: c.error,
    borderWidth: 1,
    padding: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  errorText: { color: c.error, fontSize: font.base, flex: 1 },
  empty: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, marginTop: spacing.sm },
  emptyImg: { width: "100%", height: 200, borderRadius: radius.md, backgroundColor: c.surfaceTertiary },
  emptyTitle: { fontSize: font.xl, fontWeight: "500", color: c.onSurface },
  emptyMsg: { fontSize: font.base, color: c.muted, lineHeight: 20 },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    overflow: "hidden",
    backgroundColor: c.glass,
    borderTopWidth: 0.5,
    borderTopColor: c.border,
  },
  scrim: { flex: 1, backgroundColor: c.scrim },
  sheet: {
    backgroundColor: c.surfaceSecondary,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  handle: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: c.borderStrong, marginBottom: spacing.xs },
  sheetTitle: { fontSize: font.xl, fontWeight: "500", color: c.onSurface },
  sheetMsg: { fontSize: font.base, color: c.muted, lineHeight: 20 },
}));
