import { useEffect, useRef, useState } from "react";
import { Alert, Platform, ScrollView, StatusBar, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as Notifications from "expo-notifications";
import { z } from "zod";
import { type Action, tokenSchema } from "@agent-rc/core";
import { useHosts } from "./src/useHosts";
import { useDrafts } from "./src/useDrafts";
import { PairScreen, SessionScreen } from "./src/screens";
import { Button, colors, styles } from "./src/ui";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

function Application() {
  const [roomId, setRoom] = useState<string>();
  const [sessionId, setSession] = useState<string>();
  const [pairing, setPairing] = useState(false);
  const [message, setMessage] = useState<string>();
  const [pushBusy, setPushBusy] = useState(false);
  const operations = useRef(new Map<string, string>());
  const drafts = useDrafts(roomId, sessionId);
  const remote = useHosts((source, ack) => {
    drafts.acknowledge(source, ack);
    if (operations.current.get(ack.commandId) === source) {
      operations.current.delete(ack.commandId);
      setMessage(`${ack.status}: ${ack.message}`);
    }
  });
  const host = roomId ? remote.hosts[roomId] : undefined;
  const client = roomId ? remote.client(roomId) : undefined;
  const online = host?.state.status === "online";
  const summary = host?.state.snapshot?.sessions.find((value) => value.id === sessionId);
  const selected = host?.state.snapshot?.selected;
  const known = !roomId || Boolean(host);
  function openHost(id: string) { setRoom(id); setSession(undefined); setMessage(undefined); }
  useEffect(() => {
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const id = tokenSchema.safeParse(response.notification.request.content.data?.roomId);
      if (id.success) openHost(id.data);
    };
    const listener = Notifications.addNotificationResponseReceivedListener(open);
    Notifications.getLastNotificationResponseAsync().then(open)
      .catch((failure: Error) => setMessage(`Could not open notification: ${failure.message}`));
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!remote.loading && !known) { setRoom(undefined); setSession(undefined); setMessage("That host is no longer paired with this phone."); }
  }, [known, remote.loading]);
  useEffect(() => {
    if (online && client) {
      try { client.command({ action: "sync", ...(sessionId ? { sessionId } : {}) }); }
      catch (failure) { setMessage(failure instanceof Error ? failure.message : "Could not reconcile session state"); }
    }
  }, [roomId, sessionId, online]);
  function submit(action: Action) {
    try {
      if (!client || !roomId) throw new Error("Select a connected host");
      operations.current.set(client.command(action), roomId);
    } catch (failure) { setMessage(failure instanceof Error ? failure.message : "Control failed"); }
  }
  async function togglePush() {
    if (!host || !roomId || !client) return;
    setPushBusy(true);
    try {
      if (host.state.notifications) await remote.push(roomId);
      else {
        const projectId = z.string().uuid().safeParse(process.env.EXPO_PUBLIC_EAS_PROJECT_ID);
        if (!projectId.success) throw new Error("Build with EXPO_PUBLIC_EAS_PROJECT_ID and configure APNs/FCM credentials before enabling push notifications.");
        if (Platform.OS === "android") await Notifications.setNotificationChannelAsync("agent-activity", {
          name: "Agent activity", importance: Notifications.AndroidImportance.DEFAULT,
        });
        const permission = await Notifications.requestPermissionsAsync();
        if (!permission.granted) throw new Error("Notification permission was denied");
        const result = await Notifications.getExpoPushTokenAsync({ projectId: projectId.data });
        await remote.push(roomId, result.data);
      }
    } finally { setPushBusy(false); }
  }
  function forget() {
    if (!roomId) return;
    const id = roomId;
    Alert.alert("Forget this host?", "This removes the saved pairing from this phone. It does not revoke a lost phone on the computer; reset pairing on the host for that.",
      [{ text: "Cancel", style: "cancel" }, { text: "Forget", style: "destructive", onPress: () => {
        remote.forget(id).then(() => { setRoom(undefined); setSession(undefined); })
          .catch((failure: Error) => setMessage(`Could not remove the saved identity: ${failure.message}`));
      } }]);
  }
  const banner = remote.error || drafts.error || message || host?.state.error || host?.state.snapshot?.notice;
  return <SafeAreaView style={styles.screen}>
    <StatusBar barStyle="light-content" />
    <View style={[styles.content, styles.between, { paddingVertical: 12 }]}>
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" style={styles.title}>{host ? host.phone.pairing.hostName : "Agent RC"}</Text>
        <Text style={styles.muted}>{host ? `${host.state.status} / ${online ? "encrypted and verified" : "controls disabled"}` : "Your computers. Your coding sessions."}</Text>
      </View>
      {roomId ? <Button title={sessionId ? "Sessions" : "Hosts"} onPress={() => { if (sessionId) setSession(undefined); else setRoom(undefined); }} />
        : <Button title="Pair host" onPress={() => setPairing(true)} />}
    </View>
    {banner && <View style={[styles.content, { paddingVertical: 8 }]}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{banner}</Text>
      {(remote.error || drafts.error || message) && <Button title="Dismiss message" onPress={() => { remote.setError(undefined); drafts.setError(undefined); setMessage(undefined); }} />}
    </View>}
    {pairing ? <PairScreen close={() => setPairing(false)} add={async (code) => {
      const id = await remote.add(code); setPairing(false); openHost(id);
    }} /> : summary && roomId && client ? <SessionScreen key={`${roomId}.${summary.id}`}
      summary={summary} session={selected?.id === summary.id ? selected : null} online={Boolean(online)}
      draft={drafts.text} ready={drafts.ready} pending={drafts.pending} now={client.now()} change={drafts.edit}
      send={() => drafts.send(client).catch((failure: Error) => setMessage(failure.message))}
      check={() => { try { drafts.check(client); } catch (failure) { setMessage(failure instanceof Error ? failure.message : "Delivery check failed"); } }}
      submit={submit} error={setMessage} /> : <ScrollView contentContainerStyle={styles.content}>
      {remote.loading && <Text style={styles.text}>Loading identities from secure storage...</Text>}
      {!remote.loading && !Object.keys(remote.hosts).length && <View style={styles.card}>
        <Text style={styles.heading}>No computers paired</Text>
        <Text style={styles.text}>Install and start the companion on your Mac, then pair it here. Only sessions you explicitly connect are controllable.</Text>
        <Button title="Pair your first host" onPress={() => setPairing(true)} />
      </View>}
      {!host ? Object.entries(remote.hosts).map(([id, entry]) => <View key={id} style={styles.card}>
        <Text style={styles.heading}>{entry.phone.pairing.hostName}</Text>
        <Text style={styles.muted}>{entry.phone.revoked ? "revoked" : entry.state.status} / {entry.state.snapshot?.sessions.length ?? 0} sessions</Text>
        {entry.state.error && <Text style={styles.error}>{entry.state.error}</Text>}
        <Button title={`Open ${entry.phone.pairing.hostName}`} onPress={() => openHost(id)} />
      </View>) : <>
        {!online && <Text style={styles.muted}>Cached state is not authoritative. Controls stay disabled until the host reconnects.</Text>}
        {sessionId && !summary && <Text style={styles.error}>This session is no longer available. Select a current session below.</Text>}
        {(host.state.snapshot?.sessions ?? []).map((session) => <View key={session.id} style={styles.card}>
          <Text style={styles.heading}>{session.name}</Text>
          <Text style={styles.muted}>{session.harness} / {session.status}</Text>
          {session.detail && <Text style={session.status === "error" ? styles.error : styles.muted}>{session.detail}</Text>}
          <Button title={`Open ${session.name}`} onPress={() => setSession(session.id)} />
        </View>)}
        {online && !host.state.snapshot?.sessions.length && <Text style={styles.muted}>No explicitly connected sessions. Start one from the companion.</Text>}
        <View style={styles.card}>
          <Text style={styles.heading}>Host controls</Text>
          <Button title="Reconnect" disabled={host.phone.revoked} onPress={() => { client?.stop(); client?.start(); }} />
          <Button title={host.state.notifications ? "Disable background alerts" : "Enable background alerts"}
            disabled={!online || pushBusy} onPress={() => togglePush().catch((failure: Error) => setMessage(failure.message))} />
          <Text style={styles.muted}>Alerts contain no conversation or approval details. Opening one always reconciles with the host.</Text>
          <Button title="Revoke this phone on the host" destructive disabled={!online}
            onPress={() => Alert.alert("Revoke access?", "This phone will lose access until you pair again from the computer.",
              [{ text: "Cancel", style: "cancel" }, { text: "Revoke", style: "destructive", onPress: () => submit({ action: "revoke" }) }])} />
          <Button title="Forget saved pairing" destructive onPress={forget} />
        </View>
      </>}
    </ScrollView>}
  </SafeAreaView>;
}
export default function App() {
  return <SafeAreaProvider><Application /></SafeAreaProvider>;
}
