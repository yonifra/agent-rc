import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import type { MarkedStyles } from "react-native-marked";

export const colors = {
  background: "#101714", surface: "#19231e", border: "#35473d",
  text: "#edf3ed", muted: "#b5c4b9", accent: "#83e9ac",
  danger: "#ffada5", warning: "#f1d39a",
};
export function Button({ title, onPress, disabled, destructive, style }: {
  title: string; onPress(): void; disabled?: boolean; destructive?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title}
    accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [
      styles.button, style, disabled && styles.disabled, pressed && styles.pressed,
    ]}>
    <Text style={[styles.buttonText, destructive && { color: colors.danger }]}>{title}</Text>
  </Pressable>;
}
export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 16, width: "100%", maxWidth: 900, alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  title: { color: colors.text, fontSize: 26, fontWeight: "700" },
  heading: { color: colors.text, fontSize: 18, fontWeight: "600" },
  text: { color: colors.text, fontSize: 16, lineHeight: 24 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 21 },
  terminal: { backgroundColor: "#0b100e", borderColor: colors.border, borderTopWidth: 1, borderBottomWidth: 1 },
  terminalLine: { paddingVertical: 10, fontFamily: "monospace", fontSize: 15, lineHeight: 22 },
  terminalMessage: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 10 },
  terminalPrompt: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  terminalPromptMark: { color: colors.accent, fontFamily: "monospace", fontSize: 16, lineHeight: 24, paddingTop: 12 },
  composer: { width: "100%", maxWidth: 900, alignSelf: "center", padding: 16, gap: 12,
    backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.border },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 16, gap: 8 },
  input: { minHeight: 48, color: colors.text, backgroundColor: colors.background,
    borderColor: colors.border, borderWidth: 1, borderRadius: 6, padding: 12, fontSize: 16 },
  button: { minHeight: 48, justifyContent: "center", alignItems: "center", paddingHorizontal: 16,
    paddingVertical: 12, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: "600" },
  disabled: { opacity: 0.45 },
  pressed: { backgroundColor: "#2b3d31" },
});

export const markdownStyles: MarkedStyles = {
  text: { color: colors.text, fontFamily: "monospace", fontSize: 15, lineHeight: 22 },
  paragraph: { marginTop: 0, marginBottom: 8 },
  h1: { color: colors.text, fontFamily: "monospace", fontSize: 22, fontWeight: "700", marginBottom: 8 },
  h2: { color: colors.text, fontFamily: "monospace", fontSize: 19, fontWeight: "700", marginBottom: 8 },
  h3: { color: colors.text, fontFamily: "monospace", fontSize: 17, fontWeight: "700", marginBottom: 8 },
  link: { color: colors.accent, textDecorationLine: "underline" },
  blockquote: { borderLeftColor: colors.border, borderLeftWidth: 3, paddingLeft: 8 },
  codespan: { color: colors.warning, backgroundColor: colors.surface, fontFamily: "monospace" },
  code: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, padding: 8 },
  codeText: { color: colors.text, fontFamily: "monospace" },
  hr: { backgroundColor: colors.border, height: 1 },
  table: { borderColor: colors.border },
  tableRow: { borderColor: colors.border },
  tableCell: { borderColor: colors.border },
};
