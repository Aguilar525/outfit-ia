import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { ScrollView, Text, View } from "react-native";

import { Garment, imageUrl, Outfit } from "@/src/api";
import { Button } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Props = { outfit: Outfit; index: number; garments: Record<string, Garment>; onComplete: () => void };

export function OutfitCard({ outfit, index, garments, onComplete }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.card} testID={`outfit-card-${index}`}>
      <Text style={styles.kicker}>Outfit {index + 1}</Text>
      <Text style={styles.name} testID={`outfit-name-${index}`}>{outfit.name}</Text>
      <Text style={styles.reason} testID={`outfit-reason-${index}`}>{outfit.reason}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.items}>
        {outfit.item_ids.map((id) => (
          <View key={id} style={styles.item} testID={`outfit-${index}-item-${id}`}>
            <Image source={{ uri: imageUrl(id) }} style={styles.itemImg} contentFit="cover" />
            <Text style={styles.itemLabel} numberOfLines={1}>{garments[id]?.tags.tipo ?? "prenda"}</Text>
          </View>
        ))}
      </ScrollView>
      {outfit.missing_piece.name ? (
        <View style={styles.missing} testID={`outfit-missing-${index}`}>
          <Ionicons name="add-circle-outline" size={20} color={colors.onBrandTertiary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.missingTitle}>Falta: {outfit.missing_piece.name}</Text>
            {outfit.missing_piece.why ? <Text style={styles.missingWhy}>{outfit.missing_piece.why}</Text> : null}
          </View>
        </View>
      ) : null}
      <Button testID={`complete-look-button-${index}`} label="Completa el look" icon="bag-handle-outline" variant="secondary" onPress={onComplete} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
    shadowColor: c.surfaceInverse,
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  kicker: { fontSize: font.sm, color: c.brandPrimary, fontWeight: "500", textTransform: "uppercase", letterSpacing: 0.5 },
  name: { fontSize: font.xl, color: c.onSurface, fontWeight: "500", marginTop: -spacing.sm },
  reason: { fontSize: font.base, color: c.onSurfaceSecondary, lineHeight: 20 },
  items: { gap: spacing.sm },
  item: { width: 96, gap: spacing.xs },
  itemImg: { width: 96, height: 112, borderRadius: radius.sm, backgroundColor: c.surfaceTertiary },
  itemLabel: { fontSize: font.sm, color: c.muted, textTransform: "capitalize" },
  missing: { flexDirection: "row", gap: spacing.sm, backgroundColor: c.brandTertiary, borderRadius: radius.sm, padding: spacing.md },
  missingTitle: { fontSize: font.base, color: c.onBrandTertiary, fontWeight: "500" },
  missingWhy: { fontSize: font.sm, color: c.onBrandSecondary, marginTop: 2, lineHeight: 18 },
}));
