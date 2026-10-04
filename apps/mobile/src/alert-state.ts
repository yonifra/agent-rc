import type { ActivityKind, PhoneState } from "@agent-rc/core";

export type SessionNotice = { roomId: string; sessionId: string; kind: ActivityKind };
type Seen = { boot: string; statuses: Map<string, string>; selected?: string; assistant?: string };
export class ActivityTracker {
  private hosts = new Map<string, Seen>();
  private sending = new Map<string, boolean>();
  private acknowledged = new Set<string>();
  sent(room: string, session: string) { this.sending.set(`${room}.${session}`, false); this.acknowledged.delete(`${room}.${session}`); }
  rejected(room: string, session: string) { this.sending.delete(`${room}.${session}`); }
  completed(roomId: string, sessionId: string): SessionNotice[] {
    const key = `${roomId}.${sessionId}`;
    const notified = this.sending.get(key);
    this.sending.delete(key);
    if (notified) return [];
    this.acknowledged.add(key);
    return [{ roomId, sessionId, kind: "complete" }];
  }
  observe(roomId: string, state: PhoneState): SessionNotice[] {
    if (state.status !== "online" || !state.snapshot) { this.hosts.delete(roomId); return []; }
    const snapshot = state.snapshot;
    const previous = this.hosts.get(roomId);
    const assistant = snapshot.selected?.messages.findLast((message) => message.role === "assistant")?.id;
    this.hosts.set(roomId, { boot: snapshot.bootId, statuses: new Map(snapshot.sessions.map((s) => [s.id, s.status])),
      selected: snapshot.selected?.id, assistant });
    if (!previous || previous.boot !== snapshot.bootId) return [];
    const notices: SessionNotice[] = [];
    for (const session of snapshot.sessions) {
      const key = `${roomId}.${session.id}`;
      const before = previous.statuses.get(session.id);
      if (session.status === "running" && before !== "running") this.acknowledged.delete(key);
      const kind: ActivityKind | undefined = session.status === "waiting" && before !== "waiting" ? "input" :
        session.status === "error" && before !== "error" ? "failure" :
          session.status === "idle" && (before === "running" || before === "waiting" ||
            (snapshot.selected?.id === session.id && previous.selected === session.id && assistant && previous.assistant && assistant !== previous.assistant)) ? "complete" : undefined;
      const acknowledged = kind === "complete" && this.acknowledged.delete(key);
      if (!kind || (kind === "complete" && acknowledged)) continue;
      if (kind === "complete" && this.sending.has(key)) this.sending.set(key, true);
      notices.push({ roomId, sessionId: session.id, kind });
    }
    return notices;
  }
}
