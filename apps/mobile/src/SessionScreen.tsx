import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, FlatList, Keyboard, Modal, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MAX_TEXT, type Action, type Message, type Session, type SessionSummary, autoApprovalChoice } from "@agent-rc/core";
import { Dictation, RequestCard } from "./controls";
import { MessageRow } from "./Conversation";
import { useConversationScroll } from "./useConversationScroll";
import { colors, IconButton, Status, styles } from "./ui";

export function SessionScreen({ summary, session, online, draft, ready, pending, now, change, send, check, submit, error }: {
  summary: SessionSummary; session: Session | null; online: boolean; draft: string; ready: boolean; pending: boolean;
  now: number; change(value: string): void; send(): void; check(): void; submit(action: Action): void; error(message: string): void;
}) {
  const scroll = useConversationScroll();
  const insets = useSafeAreaInsets();
  const approved = useRef(new Set<string>());
  const [recording, setRecording] = useState(false);
  const [autoApprove, setAutoApprove] = useState(false);
  const [details, setDetails] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const running = ["running", "waiting", "connecting"].includes(summary.status);
  const canSend = online && ready && !running && !pending && !recording && summary.status !== "ended" &&
    summary.capabilities.send && Boolean(draft.trim());
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboard(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => {
    if (!online) { approved.current.clear(); return; }
    if (!autoApprove) return;
    for (const request of session?.requests ?? []) {
      if (request.kind !== "permission" || request.expiresAt <= now || approved.current.has(request.id)) continue;
      const choiceId = autoApprovalChoice(request);
      if (!choiceId) continue;
      approved.current.add(request.id);
      submit({ action: "respond", sessionId: summary.id, requestId: request.id, choiceId });
    }
  }, [autoApprove, online, session?.requests, submit, summary.id, now]);
  function sendExplicitly() {
    const previous = session?.messages.findLast((message) => message.role === "user");
    if (previous?.text === draft) Alert.alert("Send this instruction again?",
      "This draft matches the last instruction. Review the conversation before repeating work.",
      [{ text: "Cancel", style: "cancel" }, { text: "Send again", onPress: send }]);
    else send();
  }
  const renderMessage = useCallback(({ item }: { item: Message }) => <MessageRow message={item} />, []);
  return <View style={styles.grow}>
    <View style={styles.sessionTools}>
      <Status value={summary.status} online={online} />
      <View style={styles.grow} />
      {autoApprove && <Text style={styles.error}>Auto-approve on</Text>}
      <IconButton title="Session details" icon="info" onPress={() => { Keyboard.dismiss(); setDetails(true); }} />
    </View>
    <View style={styles.grow}>
      <FlatList ref={scroll.list} data={session?.messages ?? []} keyExtractor={(message) => message.id}
        renderItem={renderMessage} style={styles.grow} contentContainerStyle={styles.transcript}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        removeClippedSubviews={false} maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        initialNumToRender={12} windowSize={9} scrollEventThrottle={16}
        onScroll={scroll.onScroll} onScrollBeginDrag={scroll.onScrollBeginDrag}
        onScrollEndDrag={scroll.onScrollEndDrag} onMomentumScrollBegin={scroll.onMomentumScrollBegin}
        onMomentumScrollEnd={scroll.onMomentumScrollEnd} onContentSizeChange={scroll.onContentSizeChange}
        onLayout={(event) => scroll.onLayout(event.nativeEvent.layout.height)}
        ListHeaderComponent={session?.truncated ? <Text style={styles.muted}>Earlier output is outside the mobile history window.</Text> : null}
        ListEmptyComponent={<Text style={styles.muted}>{session ? "Session ready. Enter an instruction below." : "Reconciling conversation..."}</Text>}
        ListFooterComponent={<View style={{ gap: 12 }}>
          {session?.requests.map((request) => <RequestCard key={request.id} request={request}
            sessionId={summary.id} harness={summary.harness} enabled={online} now={now} submit={submit} />)}
          {!!session?.hiddenRequests && <Text style={styles.muted}>{session.hiddenRequests} more requests will appear as these are answered.</Text>}
        </View>} />
      {scroll.paused && <IconButton title="Jump to latest output" icon="down" primary style={styles.latest} onPress={scroll.resume} />}
    </View>
    <View style={[styles.composer, { paddingBottom: keyboard ? 8 : Math.max(insets.bottom, 8) }]}>
      <View style={styles.prompt}>
        <Text accessible={false} style={styles.promptMark}>$</Text>
        <TextInput accessibilityLabel="Instruction draft" multiline maxLength={MAX_TEXT} value={draft} onChangeText={change}
          editable={ready && !recording} placeholder={ready ? "Enter instruction..." : "Loading saved draft..."}
          autoCorrect={false} autoCapitalize="none" placeholderTextColor={colors.muted}
          style={[styles.draft, keyboard && { maxHeight: 72 }]} />
      </View>
      <Dictation draft={draft} change={change} recordingChanged={setRecording} disabled={!ready} error={error}>
        {keyboard && <IconButton title="Hide keyboard" icon="keyboard" onPress={Keyboard.dismiss} />}
        <IconButton title={autoApprove ? "Disable auto-approval" : "Auto-approve tools"} icon="shield" selected={autoApprove}
          destructive={autoApprove} disabled={!online || !summary.capabilities.permissions} onPress={() => {
            if (autoApprove) { setAutoApprove(false); approved.current.clear(); return; }
            Alert.alert("Auto-approve every tool?", "Future tool requests in this session may run commands and change or delete files without review. Questions still require an answer.",
              [{ text: "Cancel", style: "cancel" }, { text: "Enable for this session", style: "destructive", onPress: () => setAutoApprove(true) }]);
          }} />
        <View style={styles.grow} />
        <IconButton title={running ? "Interrupt" : pending ? "Check unconfirmed delivery" : "Send"}
          icon={running ? "stop" : pending ? "refresh" : "send"} primary={!running} destructive={running}
          disabled={running ? !online || !summary.activeTurnId || !summary.capabilities.interrupt : pending ? !online : !canSend}
          onPress={() => {
            if (running && summary.activeTurnId) submit({ action: "interrupt", sessionId: summary.id, turnId: summary.activeTurnId });
            else if (pending) check(); else sendExplicitly();
          }} />
      </Dictation>
      {pending && <Text style={styles.small}>Instruction sent; awaiting completion.</Text>}
    </View>
    <Modal visible={details} transparent animationType="slide" onRequestClose={() => setDetails(false)}>
      <View style={styles.scrim}><View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]} accessibilityViewIsModal>
        <View style={styles.between}><Text style={styles.heading}>Session details</Text>
          <IconButton title="Close session details" icon="close" onPress={() => setDetails(false)} /></View>
        <ScrollView><Text selectable style={styles.text}>{summary.name}{"\n"}{summary.harness} / {summary.version}{"\n\n"}
          {summary.capabilities.note}{"\n\n"}{summary.detail}{"\n\n"}Session {summary.id}</Text></ScrollView>
      </View></View>
    </Modal>
  </View>;
}
