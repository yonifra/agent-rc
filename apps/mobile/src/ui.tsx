import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import type { MarkedStyles } from "react-native-marked";
import { Icon, type IconName } from "./icons";

export const colors = {
  background: "#0c1210", surface: "#16211b", raised: "#203027", border: "#33483b",
  text: "#edf3ed", muted: "#adbdaf", accent: "#83e9ac",
  agent: "#95c9ff", agentSurface: "#111e2b", agentBorder: "#3b5e7e",
  userSurface: "#152c20", userBorder: "#47865c",
  danger: "#ffada5", warning: "#f1d39a", scrim: "#000000bb",
};
export const mono = Platform.OS === "ios" ? "Menlo" : "monospace";

export function IconButton({ title, icon, onPress, disabled, destructive, selected, primary, style }: {
  title: string; icon: IconName; onPress(): void; disabled?: boolean; destructive?: boolean;
  selected?: boolean; primary?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const ink = destructive ? colors.danger : primary ? colors.background : colors.accent;
  return <Pressable accessibilityRole="button" accessibilityLabel={title}
    accessibilityState={{ disabled: Boolean(disabled), selected }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [
      styles.iconButton, primary && styles.primaryButton, selected && styles.selectedButton,
      style, disabled && styles.disabled, pressed && styles.pressed,
    ]}><Icon name={icon} color={ink} /></Pressable>;
}
export function ActionRow({ title, detail, ...button }: {
  title: string; detail?: string; icon: IconName; onPress(): void; disabled?: boolean; destructive?: boolean; selected?: boolean;
}) {
  return <View style={styles.between}>
    <View style={styles.grow}><Text style={styles.text}>{title}</Text>{detail && <Text style={styles.muted}>{detail}</Text>}</View>
    <IconButton title={title} {...button} />
  </View>;
}
export function Status({ value, online = true }: { value: string; online?: boolean }) {
  const label = !online ? "offline" : ({ idle: "ready", running: "working", waiting: "needs input" }[value] ?? value);
  const color = !online ? colors.muted : value === "waiting" ? colors.warning : value === "error" ? colors.danger : colors.accent;
  return <View style={styles.status}><View style={[styles.statusDot, { backgroundColor: color }]} />
    <Text style={[styles.statusText, { color }]}>{label}</Text></View>;
}
export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  grow: { flex: 1, minWidth: 0 },
  content: { padding: 16, gap: 16, width: "100%", maxWidth: 900, alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  title: { color: colors.text, fontSize: 22, fontWeight: "700" },
  heading: { color: colors.text, fontSize: 17, fontWeight: "600" },
  text: { color: colors.text, fontSize: 15, lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  small: { color: colors.muted, fontSize: 11, lineHeight: 16, fontFamily: mono },
  error: { color: colors.danger, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 14, gap: 10 },
  input: { minHeight: 46, color: colors.text, backgroundColor: colors.background,
    borderColor: colors.border, borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 15 },
  iconButton: { width: 44, height: 44, justifyContent: "center", alignItems: "center",
    borderRadius: 9, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  primaryButton: { backgroundColor: colors.accent, borderColor: colors.accent },
  selectedButton: { borderColor: colors.warning, backgroundColor: colors.raised },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 12, fontFamily: mono },
  header: { paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border,
    flexDirection: "row", alignItems: "center", gap: 10 },
  headerTitle: { color: colors.text, fontWeight: "700", fontSize: 17 },
  banner: { position: "absolute", left: 12, right: 12, zIndex: 20, padding: 10,
    backgroundColor: colors.surface, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.scrim },
  sheet: { maxHeight: "85%", backgroundColor: colors.background, borderTopLeftRadius: 16,
    borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 14 },
  project: { gap: 8 },
  sessionRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12,
    borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface },
  activeSession: { borderColor: colors.accent },
  message: { borderWidth: 1, borderLeftWidth: 3, borderRadius: 7, padding: 12, gap: 8, marginBottom: 10 },
  userMessage: { backgroundColor: colors.userSurface, borderColor: colors.userBorder },
  agentMessage: { backgroundColor: colors.agentSurface, borderColor: colors.agentBorder },
  activityMessage: { backgroundColor: colors.surface, borderColor: colors.border },
  errorMessage: { backgroundColor: colors.surface, borderColor: colors.danger },
  messageRole: { fontFamily: mono, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  terminalLine: { fontFamily: mono, fontSize: 14, lineHeight: 21, color: colors.text },
  transcript: { paddingHorizontal: 12, paddingVertical: 12, width: "100%", maxWidth: 900, alignSelf: "center" },
  composer: { paddingHorizontal: 12, paddingTop: 10, gap: 8, borderTopWidth: 1,
    borderTopColor: colors.border, backgroundColor: colors.background, width: "100%", maxWidth: 900, alignSelf: "center" },
  prompt: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderWidth: 1, borderColor: colors.border,
    borderRadius: 9, backgroundColor: colors.surface, paddingHorizontal: 10 },
  promptMark: { fontFamily: mono, color: colors.accent, paddingTop: 12, fontSize: 16 },
  draft: { flex: 1, minHeight: 44, maxHeight: 104, paddingVertical: 10, color: colors.text,
    fontSize: 15, lineHeight: 22, fontFamily: mono, textAlignVertical: "top" },
  toolbar: { flexDirection: "row", alignItems: "center", gap: 8 },
  latest: { position: "absolute", right: 16, bottom: 12, borderColor: colors.accent },
  sessionTools: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 6 },
});

export const markdownStyles: MarkedStyles = {
  text: { color: colors.text, fontFamily: mono, fontSize: 14, lineHeight: 21 },
  paragraph: { marginTop: 0, marginBottom: 6 },
  h1: { color: colors.text, fontFamily: mono, fontSize: 20, fontWeight: "700", marginBottom: 8 },
  h2: { color: colors.text, fontFamily: mono, fontSize: 18, fontWeight: "700", marginBottom: 8 },
  h3: { color: colors.text, fontFamily: mono, fontSize: 16, fontWeight: "700", marginBottom: 6 },
  link: { color: colors.agent, textDecorationLine: "underline" },
  blockquote: { borderLeftColor: colors.border, borderLeftWidth: 3, paddingLeft: 8 },
  codespan: { color: colors.warning, backgroundColor: colors.background, fontFamily: mono },
  code: { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, padding: 8 },
  codeText: { color: colors.text, fontFamily: mono, fontSize: 13, lineHeight: 20 },
  hr: { backgroundColor: colors.border, height: 1 },
  table: { borderColor: colors.border }, tableRow: { borderColor: colors.border }, tableCell: { borderColor: colors.border },
};
export const userMarkdownStyles: MarkedStyles = {
  ...markdownStyles, text: { ...markdownStyles.text, color: "#ceefda" },
  link: { ...markdownStyles.link, color: colors.accent },
};
