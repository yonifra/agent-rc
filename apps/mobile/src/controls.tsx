import { type ReactNode, useEffect, useRef, useState } from "react";
import { Alert, AppState, Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { ExpoSpeechRecognitionModule as Speech, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { MAX_TEXT, type Action, type PendingRequest } from "@agent-rc/core";
import { ActionRow, IconButton, colors, styles } from "./ui";
import { dictatedDraft, speechOptions } from "./speech";

export function Dictation({ draft, change, recordingChanged, disabled, error, children, compact }: {
  draft: string; change(value: string): void; recordingChanged(value: boolean): void; disabled: boolean; error(message: string): void;
  children?: ReactNode;
  compact?: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const [cloud, setCloud] = useState(false);
  const [language, setLanguage] = useState(Intl.DateTimeFormat().resolvedOptions().locale);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const prefix = useRef("");
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const mounted = useRef(true);
  const setActive = (active: boolean) => { setRecording(active); recordingChanged(active); };
  useSpeechRecognitionEvent("start", () => setActive(true));
  useSpeechRecognitionEvent("end", () => setActive(false));
  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript;
    if (typeof transcript !== "string" || !transcript) return;
    try { change(dictatedDraft(prefix.current, transcript, MAX_TEXT)); }
    catch (failure) { Speech.abort(); error(failure instanceof Error ? failure.message : "Dictation failed"); }
  });
  useSpeechRecognitionEvent("error", (event) => { setActive(false); error(`Dictation: ${event.message}`); });
  useEffect(() => {
    mounted.current = true;
    const listener = AppState.addEventListener("change", (state) => { if (state !== "active") Speech.abort(); });
    return () => { mounted.current = false; listener.remove(); Speech.abort(); };
  }, []);
  async function start(): Promise<void> {
    const options = speechOptions(language, Speech.supportsOnDeviceRecognition(), cloud);
    if (!Speech.isRecognitionAvailable()) throw new Error("A speech recognition service is not available on this device");
    const permission = await Speech.requestPermissionsAsync();
    if (!permission.granted) throw new Error("Microphone and speech permissions are required for dictation");
    if (!mounted.current) return;
    if (AppState.currentState !== "active") throw new Error("Return to the app and tap Dictate to begin");
    prefix.current = currentDraft.current ? `${currentDraft.current.trimEnd()} ` : "";
    setActive(true);
    Speech.start(options);
  }
  function chooseCloud(): void {
    if (cloud) { setCloud(false); return; }
    const service = Platform.OS === "ios" ? "Apple Speech Recognition" : Speech.getDefaultRecognitionService().packageName;
    Alert.alert("Allow cloud speech processing?",
      `${service || "Your device's speech service"} may process your audio remotely. This is separate from Agent RC's encrypted relay. No audio file is saved by this app. Consent lasts until you leave this conversation.`,
      [{ text: "Cancel", style: "cancel" }, { text: "Allow cloud speech", onPress: () => setCloud(true) }]);
  }
  return <View style={{ gap: 8 }}>
    <View style={styles.toolbar}>
      <IconButton title={recording ? "Stop dictation" : "Dictate"} icon={recording ? "stop" : "microphone"}
        selected={recording} destructive={recording} disabled={disabled}
        onPress={() => {
          if (recording) {
            try { Speech.stop(); } catch (failure) { setActive(false); error(failure instanceof Error ? failure.message : "Could not stop dictation"); }
          } else start().catch((failure: Error) => { setActive(false); error(failure.message); });
        }} />
      <IconButton title="Speech options" icon="settings" disabled={recording} onPress={() => { Keyboard.dismiss(); setOptionsOpen(true); }} />
      {children}
    </View>
    {(!compact || recording || cloud) && <Text style={styles.small}>{recording ? "REC / " : ""}{cloud ? "Cloud speech permitted" : "On-device speech"} / {draft.length}/{MAX_TEXT}</Text>}
    <Modal visible={optionsOpen} transparent animationType="fade" onRequestClose={() => setOptionsOpen(false)}>
      <KeyboardAvoidingView style={styles.grow} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={styles.scrim}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.between}><Text accessibilityRole="header" style={styles.heading}>Speech options</Text>
            <IconButton title="Close speech options" icon="close" onPress={() => setOptionsOpen(false)} /></View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
          <Text style={styles.text}>Language code</Text>
          <TextInput accessibilityLabel="Dictation language code" value={language} onChangeText={setLanguage}
            disableFullscreenUI autoCapitalize="none" autoCorrect={false} maxLength={24} style={styles.input} placeholderTextColor={colors.muted} />
          <ActionRow title={cloud ? "Use on-device only" : "Allow cloud speech"} icon={cloud ? "shield" : "globe"} onPress={chooseCloud} />
          <Text style={styles.muted}>Recording only edits an unsent draft. Audio is never sent through the relay.</Text>
          </ScrollView>
        </View>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  </View>;
}

export function RequestCard({ request, sessionId, harness, enabled, now, submit }: {
  request: PendingRequest; sessionId: string; harness: string; enabled: boolean; now: number; submit(action: Action): void;
}) {
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});
  const expired = request.expiresAt <= now;
  function choose(id: string, kind: string, label: string): void {
    const send = () => submit({ action: "respond", sessionId, requestId: request.id, choiceId: id });
    if (kind === "allow_always") Alert.alert("Grant persistent permission?", `${label}\nThis uses the scope defined by the harness.`,
      [{ text: "Cancel", style: "cancel" }, { text: "Grant permission", onPress: send }]);
    else send();
  }
  const canAnswer = request.fields.every((field) => !field.required || field.kind === "boolean" || Boolean(answers[field.name]));
  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>{harness}: {request.kind === "permission" ? "Permission required" : "Question"}</Text>
    <Text selectable style={styles.text}>{request.title}</Text>
    {expired && <Text style={styles.error}>This request expired. Reconcile with the host.</Text>}
    {request.kind === "permission" ? request.choices.map((choice) =>
      <ActionRow key={choice.id} title={`${choice.label}${choice.kind === "allow_always" ? " (persistent)" : ""}`}
        icon={choice.kind.startsWith("allow") ? "check" : "close"} destructive={choice.kind === "allow_always"}
        disabled={!enabled || expired} onPress={() => choose(choice.id, choice.kind, choice.label)} />
    ) : <>
      <Text style={styles.muted}>Do not enter passwords, API keys, or payment credentials. Complete authentication on the host instead.</Text>
      {request.fields.map((field) => <View key={field.name} style={{ gap: 8 }}>
        <Text style={styles.text}>{field.label}</Text>
        {field.kind === "boolean" ? <Switch accessibilityLabel={field.label} disabled={!enabled || expired}
          value={answers[field.name] === true} onValueChange={(value) => setAnswers((current) => ({ ...current, [field.name]: value }))} />
          : field.kind === "choice" ? field.options.map((option) =>
            <ActionRow key={option} title={`${answers[field.name] === option ? "Selected: " : ""}${option}`}
              icon={answers[field.name] === option ? "check" : "plus"} selected={answers[field.name] === option}
              disabled={!enabled || expired} onPress={() => setAnswers((current) => ({ ...current, [field.name]: option }))} />)
            : <TextInput accessibilityLabel={field.label} style={styles.input} multiline maxLength={MAX_TEXT}
              editable={enabled && !expired} value={String(answers[field.name] ?? "")}
              onChangeText={(value) => setAnswers((current) => ({ ...current, [field.name]: value }))} />}
      </View>)}
      <ActionRow title="Send answer" icon="send" disabled={!enabled || expired || !canAnswer}
        onPress={() => submit({ action: "respond", sessionId, requestId: request.id,
          answers: Object.fromEntries(request.fields.map((field) =>
            [field.name, answers[field.name] ?? (field.kind === "boolean" ? false : "")])) })} />
      {request.choices.map((choice) => <ActionRow key={choice.id} title={choice.label} icon="close" disabled={!enabled || expired}
        onPress={() => submit({ action: "respond", sessionId, requestId: request.id, choiceId: choice.id })} />)}
    </>}
  </View>;
}
