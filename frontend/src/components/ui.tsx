import Ionicons from "@react-native-vector-icons/ionicons";
import * as Haptics from "expo-haptics";
import { ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, StyleProp, Text, View, ViewStyle } from "react-native";

import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export function tap() {
  if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
}

type BtnProps = {
  label: string;
  onPress: () => void;
  testID: string;
  variant?: "primary" | "secondary" | "outline" | "danger";
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, testID, variant = "primary", icon, loading, disabled, style }: BtnProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const fg = {
    primary: colors.onBrandPrimary,
    secondary: colors.onBrandSecondary,
    outline: colors.onSurface,
    danger: colors.error,
  }[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.btn,
        styles[variant],
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
          <Text style={[styles.btnText, { color: fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, testID }: { label: string; selected?: boolean; onPress: () => void; testID: string }) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

export function StateBox({
  icon,
  title,
  message,
  loading,
  children,
  testID,
}: {
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  message?: string;
  loading?: boolean;
  children?: ReactNode;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.state} testID={testID}>
      {loading ? <ActivityIndicator size="large" color={colors.brandPrimary} /> : icon ? <Ionicons name={icon} size={40} color={colors.muted} /> : null}
      <Text style={styles.stateTitle}>{title}</Text>
      {message ? <Text style={styles.stateMsg}>{message}</Text> : null}
      {children}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  btn: {
    minHeight: 50,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  primary: { backgroundColor: c.brandPrimary },
  secondary: { backgroundColor: c.brandSecondary },
  outline: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.borderStrong },
  danger: { backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.error },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
  btnText: { fontSize: font.lg, fontWeight: "500" },
  chip: {
    height: 36,
    flexShrink: 0,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    alignItems: "center",
    justifyContent: "center",
  },
  chipSelected: { backgroundColor: c.brandSecondary, borderColor: c.brandPrimary },
  chipText: { fontSize: font.base, color: c.onSurfaceTertiary },
  chipTextSelected: { color: c.onBrandSecondary },
  fav: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.surfaceTertiary,
  },
  favOn: { backgroundColor: c.brandPrimary },
  state: { alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.md },
  stateTitle: { fontSize: font.lg, fontWeight: "500", color: c.onSurface, textAlign: "center" },
  stateMsg: { fontSize: font.base, color: c.muted, textAlign: "center", lineHeight: 20 },
}));

export function FavButton({ saved, onPress, testID, busy }: { saved: boolean; onPress: () => void; testID: string; busy?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityLabel={saved ? "Quitar de favoritos" : "Guardar en favoritos"}
      disabled={busy}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.fav, saved && styles.favOn, pressed && styles.pressed]}
    >
      <Ionicons name={saved ? "heart" : "heart-outline"} size={22} color={saved ? colors.onBrandPrimary : colors.onSurface} />
    </Pressable>
  );
}

export function goBack(router: { canGoBack: () => boolean; back: () => void; replace: (href: any) => void }, fallback: string) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
