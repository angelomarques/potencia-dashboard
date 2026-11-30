import type { PropsWithChildren, ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { colors, radius, space } from "../lib/theme";

export function Screen({
  children,
  style,
}: PropsWithChildren<{ style?: ViewStyle }>) {
  return <View style={[styles.screen, style]}>{children}</View>;
}

export function Heading({
  children,
  testID,
}: PropsWithChildren<{ testID?: string }>) {
  return (
    <Text testID={testID} style={styles.heading}>
      {children}
    </Text>
  );
}

export function Subcopy({ children }: PropsWithChildren) {
  return <Text style={styles.subcopy}>{children}</Text>;
}

export function Card({ children }: PropsWithChildren) {
  return <View style={styles.card}>{children}</View>;
}

export function Field({
  label,
  ...props
}: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        style={styles.input}
        {...props}
      />
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled,
  variant = "primary",
  loading,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: "primary" | "ghost" | "danger";
}) {
  const palette =
    variant === "danger"
      ? styles.btnDanger
      : variant === "ghost"
        ? styles.btnGhost
        : styles.btnPrimary;
  const labelStyle =
    variant === "ghost" ? styles.btnGhostLabel : styles.btnLabel;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={[styles.btn, palette, (disabled || loading) && styles.btnDisabled]}
    >
      {loading ? (
        <ActivityIndicator color={variant === "ghost" ? colors.primary : "#fff"} />
      ) : (
        <Text style={labelStyle}>{label}</Text>
      )}
    </Pressable>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) {
    return null;
  }
  return (
    <View style={styles.error}>
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export function Badge({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "muted" | "primary" | "danger";
}) {
  const bg =
    tone === "primary"
      ? styles.badgePrimary
      : tone === "danger"
        ? styles.badgeDanger
        : styles.badgeMuted;
  const fg =
    tone === "primary"
      ? styles.badgePrimaryText
      : tone === "danger"
        ? styles.badgeDangerText
        : styles.badgeMutedText;
  return (
    <View style={[styles.badge, bg]}>
      <Text style={[styles.badgeText, fg]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    padding: space.md,
    gap: space.md,
  },
  heading: {
    fontSize: 24,
    fontWeight: "700",
    color: colors.foreground,
  },
  subcopy: {
    fontSize: 14,
    color: colors.muted,
    lineHeight: 20,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: space.sm,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.foreground,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.foreground,
    backgroundColor: colors.card,
  },
  btn: {
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: space.md,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
  },
  btnPrimary: {
    backgroundColor: colors.primary,
  },
  btnDanger: {
    backgroundColor: colors.danger,
  },
  btnGhost: {
    backgroundColor: colors.primaryMuted,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  btnLabel: {
    color: colors.primaryForeground,
    fontWeight: "700",
    fontSize: 15,
  },
  btnGhostLabel: {
    color: colors.primary,
    fontWeight: "700",
    fontSize: 15,
  },
  error: {
    backgroundColor: colors.dangerMuted,
    borderRadius: radius.md,
    padding: space.sm,
  },
  errorText: {
    color: colors.danger,
    fontSize: 13,
  },
  badge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  badgeMuted: { backgroundColor: colors.border },
  badgeMutedText: { color: colors.muted },
  badgePrimary: { backgroundColor: colors.primaryMuted },
  badgePrimaryText: { color: colors.primary },
  badgeDanger: { backgroundColor: colors.dangerMuted },
  badgeDangerText: { color: colors.danger },
});
