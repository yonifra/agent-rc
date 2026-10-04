import { useEffect, useRef, useState } from "react";
import { type Ack, type PhoneClient } from "@agent-rc/core";
import { loadDraft, saveDraft } from "./storage";

export function useDrafts(roomId?: string, sessionId?: string) {
  const values = useRef<Record<string, string>>({});
  const sending = useRef(new Set<string>());
  const pending = useRef(new Map<string, { roomId: string; sessionId: string; key: string; text: string }>());
  const [revision, render] = useState(0);
  const [error, setError] = useState<string>();
  const key = roomId && sessionId ? `${roomId}.${sessionId}` : "";
  const changed = () => render((value) => value + 1);
  void revision;
  useEffect(() => {
    if (!roomId || !sessionId || Object.hasOwn(values.current, key)) return;
    let cancelled = false;
    loadDraft(roomId, sessionId).then((value) => {
      if (!cancelled) { values.current[key] = value; changed(); }
    }).catch((failure: Error) => { if (!cancelled) setError(`Cannot load the saved draft: ${failure.message}`); });
    return () => { cancelled = true; };
  }, [key, roomId, sessionId]);
  return {
    text: values.current[key] ?? "",
    ready: Boolean(key && Object.hasOwn(values.current, key)),
    pending: sending.current.has(key) || [...pending.current.values()].some((value) => value.key === key),
    error, setError,
    edit(text: string) {
      if (!roomId || !sessionId) return;
      values.current[key] = text;
      changed();
      saveDraft(roomId, sessionId, text).catch((failure: Error) => setError(`Draft is not saved: ${failure.message}. Keep the app open.`));
    },
    async send(client: PhoneClient): Promise<void> {
      if (!roomId || !sessionId || sending.current.has(key) || [...pending.current.values()].some((value) => value.key === key)) return;
      const text = values.current[key] ?? "";
      if (!text.trim()) throw new Error("Enter an instruction first");
      sending.current.add(key);
      changed();
      try {
        await saveDraft(roomId, sessionId, text);
        const id = client.command({ action: "send", sessionId, text });
        pending.current.set(id, { roomId, sessionId, key, text });
        if (values.current[key] === text) {
          values.current[key] = "";
          saveDraft(roomId, sessionId, "").catch((failure: Error) =>
            setError(`Instruction sent, but its saved draft could not be cleared: ${failure.message}`));
        }
      } finally { sending.current.delete(key); changed(); }
    },
    check(client: PhoneClient): void {
      const command = [...pending.current].find(([, value]) => value.key === key);
      if (!command) throw new Error("No unconfirmed instruction");
      client.retry(command[0]);
    },
    acknowledge(source: string, ack: Ack): string | undefined {
      const sent = pending.current.get(ack.commandId);
      if (!sent || sent.roomId !== source) return;
      if (ack.status === "accepted") return;
      pending.current.delete(ack.commandId);
      if (ack.status === "rejected") {
        if (values.current[sent.key] === "") {
          values.current[sent.key] = sent.text;
          saveDraft(sent.roomId, sent.sessionId, sent.text).catch((failure: Error) =>
            setError(`Instruction was rejected and could not be restored: ${failure.message}`));
        }
        setError(ack.message);
      }
      changed();
      return sent.sessionId;
    },
  };
}
