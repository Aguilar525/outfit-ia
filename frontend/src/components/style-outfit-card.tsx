import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Garment, imageUrl, StyleOutfit, StylePiece } from "@/src/api";
import { LookResults, useLookSearch } from "@/src/components/products";
import { FavButton, tap } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Props = {
  outfit: StyleOutfit;
  index: number;
  garments: Record<string, Garment>;
  gender: string;
  budget: string | null;
  saved: boolean;
  onToggleFav: () => void;
  favBusy?: boolean;
  testPrefix?: string;
};

export function StyleOutfitCard({ outfit, index, garments, gender, budget, saved, onToggleFav, favBusy, testPrefix = "style-outfit" }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const toBuy = outfit.pieces.filter((p) => !p.owned_id).length;
  return (
    <View style={styles.card} testID={`${testPrefix}-card-${index}`}>
      <View style={styles.headRow}>
        <View style={{ flex: 1, gap: spacing.xs }}>
          <Text style={styles.kicker}>Look {index + 1} · {toBuy ? `${toBuy} por comprar` : "todo en tu armario"}</Text>
          <Text style={styles.name} testID={`${testPrefix}-name-${index}`}>{outfit.name}</Text>
        </View>
        <FavButton testID={`${testPrefix}-fav-button-${index}`} saved={saved} busy={favBusy} onPress={onToggleFav} />
      </View>
      <Text style={styles.reason} testID={`${testPrefix}-explanation-${index}`}>{outfit.explanation}</Text>
      {outfit.weather_note ? (
        <View style={styles.weatherNote} testID={`${testPrefix}-weather-note-${index}`}>
          <Ionicons name="thermometer-outline" size={16} color={colors.onBrandSecondary} />
          <Text style={styles.weatherNoteText}>{outfit.weather_note}</Text>
        </View>
      ) : null}
      <View style={{ gap: spacing.sm }}>
        {outfit.pieces.map((p, i) => (
          <PieceRow key={i} piece={p} garment={p.owned_id ? garments[p.owned_id] : undefined} gender={gender} budget={budget} testID={`${testPrefix}-${index}-piece-${i}`} />
        ))}
      </View>
    </View>
  );
}

function PieceRow({ piece, garment, gender, budget, testID }: { piece: StylePiece; garment?: Garment; gender: string; budget: string | null; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const owned = !!piece.owned_id;
  return (
    <View style={styles.piece} testID={testID}>
      <Pressable
        disabled={owned}
        onPress={() => {
          tap();
          setOpen((o) => !o);
        }}
        style={styles.pieceRow}
        testID={`${testID}-toggle`}
      >
        {owned ? (
          <Image source={{ uri: imageUrl(piece.owned_id!) }} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={[styles.thumb, styles.buyThumb]}>
            <Ionicons name="bag-handle-outline" size={22} color={colors.onBrandTertiary} />
          </View>
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.slot}>{piece.slot}</Text>
          <Text style={styles.pieceName} numberOfLines={2}>{owned ? garment?.tags.tipo ?? piece.name : piece.name}</Text>
          <Text style={owned ? styles.ownedTag : styles.buyTag}>{owned ? "Ya lo tienes" : open ? "Ocultar tiendas" : "Buscar en tiendas"}</Text>
        </View>
        {!owned ? <Ionicons name={open ? "chevron-up" : "chevron-down"} size={20} color={colors.muted} /> : null}
      </Pressable>
      {open ? <InlineSearch piece={piece} gender={gender} budget={budget} prefix={`${testID}-search`} /> : null}
    </View>
  );
}

function InlineSearch({ piece, gender, budget, prefix }: { piece: StylePiece; gender: string; budget: string | null; prefix: string }) {
  const search = useLookSearch({ name: piece.name, query: piece.query, style: gender, budget });
  return (
    <View style={{ paddingTop: spacing.md }}>
      <LookResults {...search} prefix={prefix} compact />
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
  headRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  kicker: { fontSize: font.sm, color: c.brandPrimary, fontWeight: "500", textTransform: "uppercase", letterSpacing: 0.5 },
  name: { fontSize: font.xl, color: c.onSurface, fontWeight: "500" },
  weatherNote: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: c.brandSecondary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  weatherNoteText: { flex: 1, fontSize: font.sm, color: c.onBrandSecondary, lineHeight: 18 },
  reason: { fontSize: font.base, color: c.onSurfaceSecondary, lineHeight: 20 },
  piece: { backgroundColor: c.surface, borderRadius: radius.sm, padding: spacing.sm },
  pieceRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56 },
  thumb: { width: 56, height: 64, borderRadius: radius.sm, backgroundColor: c.surfaceTertiary },
  buyThumb: { backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  slot: { fontSize: font.sm, color: c.muted, textTransform: "uppercase", letterSpacing: 0.5 },
  pieceName: { fontSize: font.base, color: c.onSurface, fontWeight: "500", textTransform: "capitalize" },
  ownedTag: { fontSize: font.sm, color: c.success },
  buyTag: { fontSize: font.sm, color: c.brandPrimary, fontWeight: "500" },
}));
