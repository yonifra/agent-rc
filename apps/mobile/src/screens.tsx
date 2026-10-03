import { useRef, useState } from "react";
import { Alert, FlatList, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { MAX_TEXT, type Action, type Message, type Pairing, type Session, type SessionSummary, parsePairing } from "@agent-rc/core";
import { Button, colors, styles } from "./ui";
import { Dictation, RequestCard } from "./controls";

export function PairScreen({ add, close }: { add(code: string): Promise<void>; close(): void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<Pairing>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const reading = useRef(false);
  function inspect(value: string): void {
    setScanning(false);
    setCode(value);
    try { setPreview(parsePairing(value)); setError(undefined); }
    catch (failure) { setPreview(undefined); setError(failure instanceof Error ? failure.message : "Invalid pairing code"); }
  }
  async function scan(): Promise<void> {
    const response = permission?.granted ? permission : await requestPermission();
    if (!response.granted) throw new Error("Camera permission was denied. Paste the pairing code instead.");
    reading.current = false;
    setScanning(true);
  }
  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.between}><Text accessibilityRole="header" style={styles.title}>Pair your computer</Text><Button title="Cancel" onPress={close} /></View>
    <Text style={styles.text}>Start the companion on a computer you own. Scan its fresh pairing code from that trusted screen.</Text>
    {scanning ? <CameraView style={{ height: 280 }} barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
      onBarcodeScanned={({ data }) => { if (!reading.current) { reading.current = true; inspect(data); } }} />
      : <Button title="Scan pairing code" disabled={busy} onPress={() => scan().catch((failure: Error) => setError(failure.message))} />}
    <TextInput accessibilityLabel="Paste pairing code" placeholder="Or paste the code from the companion"
      placeholderTextColor={colors.muted} style={styles.input} value={code} maxLength={4096}
      autoCapitalize="none" autoCorrect={false} secureTextEntry onChangeText={(value) => { setCode(value); setPreview(undefined); }} />
    <Button title="Inspect pasted code" disabled={!code || busy} onPress={() => inspect(code)} />
    {preview && <View style={styles.card}>
      <Text style={styles.heading}>{preview.hostName}</Text>
      <Text style={styles.muted}>{new URL(preview.relay).host}</Text>
      <Text selectable style={styles.muted}>Host key: {preview.hostPublicKey.slice(0, 24)}</Text>
      <Text style={styles.text}>Continue only if this code is displayed on your own computer. The relay never receives your private key.</Text>
      <Button title={busy ? "Saving pairing..." : "Pair this computer"} disabled={busy}
        onPress={() => {
          setBusy(true);
          add(code).catch((failure: Error) => setError(failure.message)).finally(() => setBusy(false));
        }} />
    </View>}
    {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </ScrollView>;
}

export function SessionScreen({ summary, session, online, draft, ready, pending, now, change, send, check, submit, error }: {
  summary: SessionSummary; session: Session | null; online: boolean; draft: string; ready: boolean; pending: boolean;
  now: number; change(value: string): void; send(): void; check(): void; submit(action: Action): void; error(message: string): void;
}) {
  const list = useRef<FlatList<Message>>(null);
  const follow = useRef(true);
  const [recording, setRecording] = useState(false);
  const running = ["running", "waiting", "connecting"].includes(summary.status);
  const canSend = online && ready && !running && !pending && !recording && summary.status !== "ended" && summary.capabilities.send && Boolean(draft.trim());
  function sendExplicitly(): void {
    const previous = session?.messages.findLast((message) => message.role === "user");
    if (previous?.text === draft) Alert.alert("Send this instruction again?",
      "This draft matches the last instruction. Review the conversation before repeating work.",
      [{ text: "Cancel", style: "cancel" }, { text: "Send again", onPress: send }]);
    else send();
  }
  return <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
    <FlatList ref={list} data={session?.messages ?? []} keyExtractor={(message) => message.id}
      contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
      onScroll={({ nativeEvent }) => { follow.current = nativeEvent.contentOffset.y + nativeEvent.layoutMeasurement.height >= nativeEvent.contentSize.height - 80; }}
      scrollEventThrottle={100}
      onLayout={() => { if (follow.current) list.current?.scrollToEnd({ animated: false }); }}
      onContentSizeChange={() => { if (follow.current) list.current?.scrollToEnd({ animated: false }); }}
      ListHeaderComponent={<View style={{ gap: 8, marginBottom: 16 }}>
      <View style={styles.between}>
        <View style={{ flex: 1 }}><Text accessibilityRole="header" style={styles.heading}>{summary.name}</Text>
          <Text style={styles.muted}>{summary.harness} / {online ? summary.status : `last seen ${summary.status} / offline`}</Text></View>
        <Button title="Interrupt" destructive disabled={!online || !summary.activeTurnId || !["running", "waiting"].includes(summary.status) || !summary.capabilities.interrupt}
          onPress={() => { if (summary.activeTurnId) submit({ action: "interrupt", sessionId: summary.id, turnId: summary.activeTurnId }); }} />
      </View>
      <Text style={styles.muted}>{summary.capabilities.note}</Text>
      {summary.detail && <Text style={summary.status === "error" ? styles.error : styles.muted}>{summary.detail}</Text>}
      {session?.truncated && <Text style={styles.muted}>Earlier content is outside the mobile history window. The harness retains its own history.</Text>}
      </View>}
      ListEmptyComponent={<Text style={styles.muted}>{session ? "No conversation yet. Send the first instruction below." : "Waiting for authoritative conversation state..."}</Text>}
      renderItem={({ item }) => <View style={[styles.card, item.role === "user" && { borderLeftColor: colors.accent, borderLeftWidth: 3 }]}>
        <Text style={styles.muted}>{item.role.toUpperCase()} / {new Date(item.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
        <Text selectable style={item.role === "error" ? styles.error : item.role === "activity" ? styles.muted : styles.text}>{item.text}</Text>
      </View>}
      ListFooterComponent={<View style={{ gap: 12, paddingTop: 16 }}>
      {session?.requests.map((request) =>
        <RequestCard key={request.id} request={request} sessionId={summary.id} harness={summary.harness} enabled={online} now={now} submit={submit} />)}
      {!!session?.hiddenRequests && <Text style={styles.muted}>{session.hiddenRequests} more requests will appear as these are answered.</Text>}
      <TextInput accessibilityLabel="Instruction draft" multiline maxLength={MAX_TEXT} value={draft} onChangeText={change}
        editable={ready && !recording} placeholder={ready ? "Write a follow-up instruction..." : "Loading saved draft..."}
        onFocus={() => { follow.current = true; list.current?.scrollToEnd({ animated: true }); }}
        placeholderTextColor={colors.muted} style={[styles.input, { minHeight: 56, maxHeight: 144 }]} />
      <Dictation draft={draft} change={change} recordingChanged={setRecording} disabled={!ready} error={error}>
        <Button title="Send" disabled={!canSend} onPress={sendExplicitly} />
      </Dictation>
      {pending && <Text style={styles.muted}>Awaiting confirmation. Review the conversation before retrying any work.</Text>}
      {pending && <Button title="Check unconfirmed delivery" disabled={!online} onPress={check} />}
      </View>} />
  </KeyboardAvoidingView>;
}
