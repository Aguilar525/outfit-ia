import Ionicons from "@react-native-vector-icons/ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LookResults, useLookSearch } from "@/src/components/products";
import { Button, goBack } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function CompleteLook() {
  const params = useLocalSearchParams<{ name: string; why?: string; query?: string; style?: string; budget?: string }>();
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const search = useLookSearch(
    params.name ? { name: params.name, why: params.why, query: params.query, style: params.style, budget: params.budget } : null,
  );
  const piece = search.look?.piece ?? (params.name ? { name: params.name, why: params.why ?? "" } : null);
  const loading = search.loading;
  const content = params.name ? (
    <LookResults {...search} prefix="look" />
  ) : (
    <Text style={styles.pieceWhy}>No hay ninguna prenda que buscar.</Text>
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="look-back-button" onPress={() => goBack(router, "/outfits")} style={styles.back} accessibilityLabel="Volver">
          <Ionicons name="chevron-back" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>Completa el look</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}>
        {piece ? (
          <View style={styles.piece} testID="look-missing-piece">
            <Text style={styles.pieceKicker}>Falta</Text>
            <Text style={styles.pieceName}>{piece.name}</Text>
            {piece.why ? <Text style={styles.pieceWhy}>{piece.why}</Text> : null}
          </View>
        ) : null}
        {content}
        {!loading ? <Button testID="look-back-to-outfits-button" label="Volver" variant="outline" onPress={() => goBack(router, "/outfits")} /> : null}
      </ScrollView>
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
}));
