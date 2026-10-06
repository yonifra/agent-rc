import { Alert, Modal, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SessionSummary } from "@agent-rc/core";
import type { HostView } from "./useHosts";
import { Icon } from "./icons";
import { projectGroups } from "./navigation";
import { colors, IconButton, Status, styles } from "./ui";

function Projects({ sessions, online, selected, open, remove }: {
  sessions: SessionSummary[]; online: boolean; selected?: string; open(id: string): void;
  remove?(id: string): void;
}) {
  return <>{projectGroups(sessions).map((project) => <View key={project.name} style={styles.project}>
    <View style={styles.row}><Icon name="folder" color={colors.muted} size={18} />
      <Text accessibilityRole="header" style={[styles.heading, styles.grow]}>{project.name}</Text>
      <Text style={styles.small}>{project.sessions.length} session{project.sessions.length === 1 ? "" : "s"}</Text></View>
    {project.sessions.map((session) => <View key={session.id}
      style={[styles.sessionRow, selected === session.id && styles.activeSession]}>
      <Icon name="terminal" color={colors.accent} />
      <View style={styles.grow}><Text style={styles.text}>{session.harness} <Text style={styles.small}>#{session.id.slice(0, 6)}</Text></Text>
        <Status value={session.status} online={online} /></View>
      <IconButton title={`Open ${session.name} with ${session.harness} (${session.id.slice(0, 6)})`}
        icon={selected === session.id ? "check" : "terminal"} selected={selected === session.id} onPress={() => open(session.id)} />
      {session.status === "ended" && remove && <IconButton title={`Delete ended session ${session.name}`}
        icon="trash" destructive disabled={!online} onPress={() => Alert.alert("Delete this session?",
          "This permanently removes its saved conversation from the companion.",
          [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => remove(session.id) }])} />}
    </View>)}
  </View>)}</>;
}
export function HostBrowser({ hosts, roomId, loading, openHost, openSession, deleteSession, pair }: {
  hosts: Record<string, HostView>; roomId?: string; loading: boolean;
  openHost(id: string): void; openSession(roomId: string, id: string): void;
  deleteSession(roomId: string, id: string): void; pair(): void;
}) {
  const host = roomId ? hosts[roomId] : undefined;
  return <ScrollView style={styles.grow} contentContainerStyle={styles.content}>
    {loading && <Text style={styles.muted}>Loading saved computers...</Text>}
    {!loading && !Object.keys(hosts).length && <View style={styles.card}>
      <Icon name="computer" size={32} color={colors.accent} />
      <Text style={styles.heading}>No computers paired</Text>
      <Text style={styles.text}>Start npm run wireless on your Mac, then scan its QR code to connect your coding sessions.</Text>
      <View style={styles.between}><Text style={styles.muted}>Pair your first computer</Text>
        <IconButton title="Pair your first host" icon="qr" primary onPress={pair} /></View>
    </View>}
    {!host ? Object.entries(hosts).map(([id, entry]) => {
      const sessions = entry.state.snapshot?.sessions ?? [];
      return <View key={id} style={styles.card}>
        <View style={styles.between}><Icon name="computer" color={colors.accent} size={26} />
          <View style={styles.grow}><Text style={styles.heading}>{entry.phone.pairing.hostName}</Text>
            <Text style={styles.muted}>{projectGroups(sessions).length} projects / {sessions.length} sessions</Text></View>
          <IconButton title={`Open ${entry.phone.pairing.hostName}`} icon="sessions" onPress={() => openHost(id)} /></View>
        <Status value={entry.state.status} online={entry.state.status === "online"} />
        {entry.state.error && <Text style={styles.error} numberOfLines={2}>{entry.state.error}</Text>}
      </View>;
    }) : <>
      <Text style={styles.small}>CONNECTED PROJECTS</Text>
      {host.state.status !== "online" && <Text style={styles.error}>Offline. These are cached sessions; controls remain disabled until reconnection.</Text>}
      <Projects sessions={host.state.snapshot?.sessions ?? []} online={host.state.status === "online"}
        open={(id) => openSession(roomId!, id)} remove={(id) => deleteSession(roomId!, id)} />
      {!host.state.snapshot?.sessions.length && <Text style={styles.muted}>No connected sessions. Start one from the companion on your computer.</Text>}
    </>}
  </ScrollView>;
}
export function SessionSwitcher({ visible, hosts, roomId, sessionId, close, open }: {
  visible: boolean; hosts: Record<string, HostView>; roomId?: string; sessionId?: string;
  close(): void; open(roomId: string, sessionId: string): void;
}) {
  const insets = useSafeAreaInsets();
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
    <View style={styles.scrim}><View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]} accessibilityViewIsModal>
      <View style={styles.between}><Text accessibilityRole="header" style={styles.heading}>Switch session</Text>
        <IconButton title="Close session switcher" icon="close" onPress={close} /></View>
      <ScrollView contentContainerStyle={{ gap: 20 }}>
        {Object.entries(hosts).map(([id, host]) => <View key={id} style={{ gap: 12 }}>
          <Text style={styles.small}>{host.phone.pairing.hostName.toUpperCase()}</Text>
          <Projects sessions={host.state.snapshot?.sessions ?? []} online={host.state.status === "online"}
            selected={id === roomId ? sessionId : undefined} open={(session) => { open(id, session); close(); }} />
        </View>)}
      </ScrollView>
    </View></View>
  </Modal>;
}
