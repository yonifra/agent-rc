import { useEffect, useRef, useState } from "react";
import { Alert, BackHandler, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StatusBar, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { z } from "zod";
import { type Action, activityText, tokenSchema } from "@agent-rc/core";
import { useHosts } from "./src/useHosts";
import { useDrafts } from "./src/useDrafts";
import { useAlerts } from "./src/useAlerts";
import { PairScreen } from "./src/screens";
import { SessionScreen } from "./src/SessionScreen";
import { HostBrowser, SessionSwitcher } from "./src/SessionBrowser";
import { usageText } from "./src/conversation-state";
import { ActionRow, IconButton, Status, styles } from "./src/ui";

function Application() {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const compactKeyboard = window.height < 500 || window.fontScale > 1.3;
  const [roomId, setRoom] = useState<string>();
  const [sessionId, setSession] = useState<string>();
  const [pairing, setPairing] = useState(false);
  const [settings, setSettings] = useState(false);
  const [switcher, setSwitcher] = useState(false);
  const [details, setDetails] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [message, setMessage] = useState<string>();
  const [dismissed, setDismissed] = useState<string>();
  const [pushBusy, setPushBusy] = useState(false);
  const operations = useRef(new Map<string, string>());
  const asked = useRef(false);
  const drafts = useDrafts(roomId, sessionId);
  const alerts = useAlerts(setMessage);
  const remote = useHosts((source, ack) => {
    const settled = drafts.acknowledge(source, ack);
    if (settled) {
      if (ack.status === "applied") alerts.completed(source, settled);
      else alerts.rejected(source, settled);
    }
    if (operations.current.get(ack.commandId) === source) {
      operations.current.delete(ack.commandId);
      if (ack.status === "rejected") setMessage(ack.message);
    }
  }, alerts.observe);
  const host = roomId ? remote.hosts[roomId] : undefined;
  const client = roomId ? remote.client(roomId) : undefined;
  const online = host?.state.status === "online";
  const summary = host?.state.snapshot?.sessions.find((value) => value.id === sessionId);
  const selected = host?.state.snapshot?.selected;
  const known = !roomId || Boolean(host);
  function openHost(id: string) { Keyboard.dismiss(); setRoom(id); setSession(undefined); setMessage(undefined); setSettings(false); setDetails(false); }
  function openSession(room: string, session: string) {
    Keyboard.dismiss(); setRoom(room); setSession(session); setMessage(undefined); setSettings(false); setPairing(false); setDetails(false);
  }
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboard(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (Keyboard.isVisible()) { Keyboard.dismiss(); return true; }
      if (pairing) { setPairing(false); return true; }
      if (sessionId) { setSession(undefined); return true; }
      if (roomId) { setRoom(undefined); return true; }
      return false;
    });
    return () => listener.remove();
  }, [pairing, roomId, sessionId]);
  useEffect(() => {
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const data = response.notification.request.content.data;
      const room = tokenSchema.safeParse(data?.roomId);
      const session = z.string().uuid().safeParse(data?.sessionId);
      if (room.success) {
        if (session.success) openSession(room.data, session.data); else openHost(room.data);
        Notifications.clearLastNotificationResponseAsync().catch((failure: Error) => setMessage(failure.message));
      }
    };
    const listener = Notifications.addNotificationResponseReceivedListener(open);
    Notifications.getLastNotificationResponseAsync().then(open).catch((failure: Error) => setMessage(failure.message));
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!remote.loading && !known) { setRoom(undefined); setSession(undefined); setMessage("That computer is no longer paired."); }
  }, [known, remote.loading]);
  useEffect(() => {
    if (online && client) {
      try { client.command({ action: "sync", ...(sessionId ? { sessionId } : {}) }); }
      catch (failure) { setMessage(failure instanceof Error ? failure.message : "Could not reconcile session state"); }
    }
  }, [roomId, sessionId, online]);
  useEffect(() => {
    if (online && sessionId && !summary) {
      setSession(undefined); setMessage("That session is no longer available. Choose a connected session.");
    }
  }, [online, sessionId, summary]);
  useEffect(() => {
    if (!asked.current && Object.values(remote.hosts).some((value) => value.state.status === "online")) {
      asked.current = true;
      alerts.enable().catch((failure: Error) => setMessage(failure.message));
    }
  }, [remote.hosts]);
  async function enablePush(id: string) {
    const projectId = z.string().uuid().parse(Constants.expoConfig?.extra?.eas?.projectId);
    const result = await Notifications.getExpoPushTokenAsync({ projectId });
    await remote.push(id, result.data);
  }
  async function togglePush() {
    if (!roomId || !host) return;
    setPushBusy(true);
    try {
      if (host.phone.pushToken) await remote.push(roomId);
      else { await alerts.enable(); await enablePush(roomId); }
    } finally { setPushBusy(false); }
  }
  function submit(action: Action) {
    try {
      if (!client || !roomId) throw new Error("Select a connected computer");
      operations.current.set(client.command(action), roomId);
    } catch (failure) { setMessage(failure instanceof Error ? failure.message : "Control failed"); }
  }
  function deleteSession(room: string, id: string) {
    try {
      const connection = remote.client(room);
      if (!connection) throw new Error("Reconnect before deleting a session");
      operations.current.set(connection.command({ action: "delete", sessionId: id }), room);
    } catch (failure) { setMessage(failure instanceof Error ? failure.message : "Session could not be deleted"); }
  }
  async function send() {
    if (!client || !roomId || !sessionId) return;
    alerts.sent(roomId, sessionId);
    try { await drafts.send(client); }
    catch (failure) { alerts.rejected(roomId, sessionId); setMessage(failure instanceof Error ? failure.message : "Instruction could not be sent"); }
  }
  function forget() {
    if (!roomId) return;
    const id = roomId;
    Alert.alert("Forget this computer?", "This removes its saved pairing from this phone. To revoke a lost phone, reset pairing on the computer.",
      [{ text: "Cancel", style: "cancel" }, { text: "Forget", style: "destructive", onPress: () => {
        remote.forget(id).then(() => { setRoom(undefined); setSession(undefined); setSettings(false); })
          .catch((failure: Error) => setMessage(failure.message));
      } }]);
  }
  const candidate = remote.error || drafts.error || message || host?.state.error || host?.state.snapshot?.notice;
  const banner = candidate === dismissed ? undefined : candidate;
  useEffect(() => { if (!candidate) setDismissed(undefined); }, [candidate]);
  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : "height"}>
    <SafeAreaView edges={["top", "left", "right"]} style={styles.screen}>
      <StatusBar barStyle="light-content" />
      {summary && keyboard && compactKeyboard ? <View style={[styles.between, { paddingHorizontal: 12, paddingVertical: 4 }]}>
        <Text numberOfLines={1} style={[styles.small, styles.grow]}>{summary.name} / {summary.harness}</Text>
        <Status value={summary.status} online={Boolean(online)} />
      </View> : <View style={styles.header}>
        {roomId && !pairing && <IconButton title={sessionId ? "Back to projects" : "Back to computers"} icon="back" onPress={() => {
          Keyboard.dismiss(); if (sessionId) setSession(undefined); else setRoom(undefined);
        }} />}
        <View style={styles.grow}>
          {summary && <Text numberOfLines={1} style={styles.small}>{host?.phone.pairing.hostName}</Text>}
          <Text accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>{summary?.name ?? host?.phone.pairing.hostName ?? "Agent RC"}</Text>
          {summary ? <View style={styles.row}><Text style={styles.small}>{summary.harness}</Text>
            <Status value={summary.status} online={Boolean(online)} />
            {summary.usage && <Text style={styles.small}>{usageText(summary.usage)}</Text>}</View> :
            <Text numberOfLines={1} style={styles.small}>{host ? (online ? "Encrypted and verified / projects" : "Offline / controls disabled") : "YOUR COMPUTERS / CODING SESSIONS"}</Text>}
        </View>
        {summary && <IconButton title="Session details" icon="info" onPress={() => { Keyboard.dismiss(); setDetails(true); }} />}
        {host && <IconButton title={summary ? "Switch session" : "Computer settings"} icon={summary ? "sessions" : "settings"}
          onPress={() => { Keyboard.dismiss(); if (summary) setSwitcher(true); else setSettings(true); }} />}
        {!host && <IconButton title="Pair host" icon="qr" onPress={() => setPairing(true)} />}
      </View>}
      {banner && <View style={[styles.banner, styles.between, { top: insets.top + 64 }]}>
        <Text accessibilityRole="alert" accessibilityLabel={banner} numberOfLines={2} style={[styles.error, styles.grow]}>{banner}</Text>
        <IconButton title="Dismiss message" icon="close" onPress={() => {
          remote.setError(undefined); drafts.setError(undefined); setMessage(undefined);
          setDismissed(banner);
        }} />
      </View>}
      {alerts.notice && !banner && <View style={[styles.banner, styles.between, { top: insets.top + 64 }]}>
        <Text accessibilityLiveRegion="polite" style={[styles.muted, styles.grow]}>{activityText(alerts.notice.kind).body}</Text>
        <IconButton title="Open alerted session" icon="terminal" onPress={() => {
          if (alerts.notice) openSession(alerts.notice.roomId, alerts.notice.sessionId); alerts.dismiss();
        }} />
        <IconButton title="Dismiss activity notice" icon="close" onPress={alerts.dismiss} />
      </View>}
      {pairing ? <PairScreen close={() => setPairing(false)} add={async (code) => {
        const id = await remote.add(code); setPairing(false); openHost(id);
      }} /> : summary && roomId && client ? <SessionScreen key={`${roomId}.${summary.id}`}
        summary={summary} session={selected?.id === summary.id ? selected : null} online={Boolean(online)}
        draft={drafts.text} ready={drafts.ready} pending={drafts.pending} now={client.now()} change={drafts.edit}
        keyboard={keyboard} compact={keyboard && compactKeyboard} details={details} closeDetails={() => setDetails(false)}
        send={send} check={() => { try { drafts.check(client); } catch (failure) { setMessage(failure instanceof Error ? failure.message : "Delivery check failed"); } }}
        submit={submit} error={setMessage} /> :
        <HostBrowser hosts={remote.hosts} roomId={roomId} loading={remote.loading} openHost={openHost}
            openSession={openSession} deleteSession={deleteSession} pair={() => setPairing(true)} />}
      <SessionSwitcher visible={switcher} hosts={remote.hosts} roomId={roomId} sessionId={sessionId}
        close={() => setSwitcher(false)} open={openSession} />
      <Modal visible={settings && Boolean(host)} transparent animationType="slide" onRequestClose={() => setSettings(false)}>
        <View style={styles.scrim}><View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]} accessibilityViewIsModal>
          <View style={styles.between}><Text style={styles.heading}>Computer settings</Text>
            <IconButton title="Close computer settings" icon="close" onPress={() => setSettings(false)} /></View>
          <ScrollView contentContainerStyle={{ gap: 16 }}>
            <Text style={styles.muted}>{host?.phone.pairing.hostName}</Text>
            <ActionRow title="Reconnect" icon="refresh" disabled={host?.phone.revoked}
              onPress={() => { client?.stop(); client?.start(); }} />
            <ActionRow title="Notification permission" detail={alerts.permission ? "Allowed / sound and vibration use system settings" : "Disabled"}
              icon="bell" onPress={() => {
                (alerts.permission ? Linking.openSettings() : alerts.enable()).catch((failure: Error) => setMessage(failure.message));
              }} />
            <ActionRow title={host?.phone.pushToken ? "Disable background alerts" : "Enable background alerts"}
              detail={host?.state.notifications ? "Registered with the relay" : "Needs Firebase/Expo credentials and a push-enabled relay"}
              icon={host?.phone.pushToken ? "bellOff" : "bell"} disabled={!online || pushBusy}
              onPress={() => togglePush().catch((failure: Error) => setMessage(failure.message))} />
            <Text style={styles.small}>Notifications never include conversation text, repository names or approval details.</Text>
            <ActionRow title="Revoke this phone on the host" icon="shield" destructive disabled={!online}
              onPress={() => Alert.alert("Revoke access?", "This phone will lose access until you pair again from the computer.",
                [{ text: "Cancel", style: "cancel" }, { text: "Revoke", style: "destructive", onPress: () => submit({ action: "revoke" }) }])} />
            <ActionRow title="Forget saved pairing" icon="trash" destructive onPress={forget} />
            {(message || host?.state.error) && <Text selectable style={styles.error}>{message || host?.state.error}</Text>}
          </ScrollView>
        </View></View>
      </Modal>
    </SafeAreaView>
  </KeyboardAvoidingView>;
}
export default function App() { return <SafeAreaProvider><Application /></SafeAreaProvider>; }
