import { useRef, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { type Pairing, parsePairing } from "@agent-rc/core";
import { ActionRow, colors, IconButton, styles } from "./ui";

export function PairScreen({ add, close }: { add(code: string): Promise<void>; close(): void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<Pairing>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const reading = useRef(false);
  function inspect(value: string): void {
    setScanning(false); setCode(value);
    try { setPreview(parsePairing(value)); setError(undefined); }
    catch (failure) { setPreview(undefined); setError(failure instanceof Error ? failure.message : "Invalid pairing code"); }
  }
  async function scan() {
    const response = permission?.granted ? permission : await requestPermission();
    if (!response.granted) throw new Error("Camera permission was denied. Paste the pairing code instead.");
    reading.current = false; setScanning(true);
  }
  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.between}><Text accessibilityRole="header" style={styles.title}>Pair your computer</Text>
      <IconButton title="Cancel pairing" icon="close" onPress={close} /></View>
    <Text style={styles.text}>Run npm run wireless on your Mac, then scan its fresh QR code. Only pair from a computer you own.</Text>
    {scanning ? <CameraView style={{ height: 280 }} barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
      onBarcodeScanned={({ data }) => { if (!reading.current) { reading.current = true; inspect(data); } }} />
      : <ActionRow title="Scan pairing code" icon="qr" disabled={busy} onPress={() => scan().catch((failure: Error) => setError(failure.message))} />}
    <TextInput accessibilityLabel="Paste pairing code" placeholder="Or paste the companion's pairing code"
      placeholderTextColor={colors.muted} style={styles.input} value={code} maxLength={4096}
      autoCapitalize="none" autoCorrect={false} secureTextEntry onChangeText={(value) => { setCode(value); setPreview(undefined); }} />
    <ActionRow title="Inspect pasted code" icon="check" disabled={!code || busy} onPress={() => inspect(code)} />
    {preview && <View style={styles.card}>
      <Text style={styles.heading}>{preview.hostName}</Text><Text style={styles.muted}>{new URL(preview.relay).host}</Text>
      <Text selectable style={styles.small}>Host key: {preview.hostPublicKey.slice(0, 24)}</Text>
      {new URL(preview.relay).protocol === "ws:" && <Text style={styles.error}>
        This is a local-development address. For a wireless phone, generate a new code with npm run wireless.</Text>}
      <Text style={styles.text}>Verify this invitation is displayed on your own computer. Private keys never leave your devices.</Text>
      <ActionRow title={busy ? "Saving pairing..." : "Pair this computer"} icon="check" disabled={busy} onPress={() => {
        setBusy(true); add(code).catch((failure: Error) => setError(failure.message)).finally(() => setBusy(false));
      }} />
    </View>}
    {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </ScrollView>;
}
