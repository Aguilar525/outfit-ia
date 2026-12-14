import Ionicons from "@react-native-vector-icons/ionicons";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Garment, Outfit, StyleOutfit } from "@/src/api";
import { OutfitCard } from "@/src/components/outfit-card";
import { StyleOutfitCard } from "@/src/components/style-outfit-card";
import { Button, goBack, StateBox } from "@/src/components/ui";
import { useFavorites } from "@/src/favorites";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

export default function Favorites() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const favs = useFavorites();
  const garments = useQuery({ queryKey: ["garments"], queryFn: () => api<Garment[]>("/garments") });
  const byId = Object.fromEntries((garments.data ?? []).map((g) => [g.id, g]));

  let body;
  if (favs.query.isLoading) {
    body = <StateBox testID="favorites-loading" loading title="Cargando favoritos..." />;
  } else if (favs.query.isError) {
    body = (
      <StateBox testID="favorites-error" icon="cloud-offline-outline" title="No se pudieron cargar tus favoritos" message={(favs.query.error as Error).message}>
        <Button testID="favorites-retry-button" label="Reintentar" variant="outline" onPress={() => favs.query.refetch()} />
      </StateBox>
    );
  } else if (!favs.list.length) {
    body = (
      <StateBox testID="favorites-empty" icon="heart-outline" title="Aún no tienes favoritos" message="Toca el corazón en cualquier outfit para guardarlo aquí.">
        <Button testID="favorites-go-outfits-button" label="Crear outfits" variant="outline" onPress={() => router.push("/outfits")} />
        <Button testID="favorites-go-style-button" label="Cambiar mi estilo" variant="outline" onPress={() => router.push("/style")} />
      </StateBox>
    );
  } else {
    body = favs.list.map((f, i) => {
      const unsave = () => favs.toggle.mutate({ kind: f.kind, source_key: f.source_key, outfit: f.outfit, context: f.context });
      return (
        <View key={f.id} style={{ gap: spacing.xs }}>
          {f.context.label ? <Text style={styles.ctx}>{f.context.label}</Text> : null}
          {f.kind === "wardrobe" ? (
            <OutfitCard
              index={i}
              testPrefix="fav-outfit"
              outfit={f.outfit as Outfit}
              garments={byId}
              saved
              onToggleFav={unsave}
              onComplete={() => {
                const o = f.outfit as Outfit;
                router.push({ pathname: "/look", params: { name: o.missing_piece.name, why: o.missing_piece.why, query: o.missing_piece.query, style: f.context.style ?? "unisex" } });
              }}
            />
          ) : (
            <StyleOutfitCard
              index={i}
              testPrefix="fav-style"
              outfit={f.outfit as StyleOutfit}
              garments={byId}
              gender={f.context.gender ?? "unisex"}
              budget={f.context.budget ?? null}
              saved
              onToggleFav={unsave}
            />
          )}
        </View>
      );
    });
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="favorites-back-button" onPress={() => goBack(router, "/")} style={styles.back} accessibilityLabel="Volver">
          <Ionicons name="chevron-back" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>Favoritos</Text>
      </View>
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}
        refreshControl={<RefreshControl refreshing={favs.query.isRefetching} onRefresh={() => { favs.query.refetch(); }} tintColor={colors.brandPrimary} />}
      >
        {body}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.sm, paddingBottom: spacing.xs, gap: spacing.xs },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { fontSize: font.xxl, fontWeight: "500", color: c.onSurface },
  ctx: { fontSize: font.sm, color: c.muted, paddingHorizontal: spacing.xs },
}));
