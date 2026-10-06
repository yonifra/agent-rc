import { createHash, randomUUID } from "node:crypto";
import {
  type Ack, type Command, type HarnessName, type PendingRequest, type Session,
  type SessionSummary, type Snapshot, MAX_TEXT, MAX_PLAINTEXT_BYTES, commandSchema, requestSchema,
} from "@agent-rc/core";
import { type Adapter, type Answer, type HarnessEvents, startHarness } from "./harness";

type Entry = { session: Session; adapter?: Adapter; abort: AbortController; messageKeys: Map<string, string>; interrupting: boolean };
type Pending = { sessionId: string; request: PendingRequest; resolve(answer: Answer): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };
export class Controller {
  readonly bootId = randomUUID();
  readonly sessions = new Map<string, Entry>();
  private pending = new Map<string, Pending>();
  private commands = new Map<string, { fingerprint: string; result: Promise<Ack>; expires: number; done: boolean }>();
  private listeners = new Set<() => void>();
  notice?: string;
  constructor(
    readonly hostName: string,
    private factory: (name: HarnessName, cwd: string, events: HarnessEvents, signal: AbortSignal) => Promise<Adapter> = startHarness,
  ) {}
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private changed(): void { for (const listener of this.listeners) listener(); }
  reportStorageError(message: string): void {
    this.notice = `History could not be saved: ${message}. New instructions are disabled until the companion restarts.`;
    this.changed();
  }
  restore(history: Session[]): void {
    for (const session of history.slice(-24)) {
      this.sessions.set(session.id, { session: {
        ...session, status: "ended", detail: "Previous companion runtime ended. This is history, not a live attachment.", requests: [], activeTurnId: undefined,
      }, abort: new AbortController(), messageKeys: new Map(), interrupting: false });
    }
  }
  async add(name: HarnessName, cwd: string, label: string): Promise<string> {
    if (this.sessions.size >= 32) {
      const oldest = [...this.sessions.values()].find((entry) => entry.session.status === "ended");
      if (!oldest) throw new Error("Maximum 32 connected sessions reached");
      this.sessions.delete(oldest.session.id);
    }
    const id = randomUUID();
    const entry: Entry = {
      session: { id, name: label, harness: name, version: "", status: "connecting", detail: "",
        capabilities: { send: false, interrupt: false, permissions: false, questions: false, note: "Connecting" },
        messages: [], requests: [], truncated: false },
      abort: new AbortController(), messageKeys: new Map(), interrupting: false,
    };
    this.sessions.set(id, entry);
    this.changed();
    try {
      entry.adapter = await this.factory(name, cwd, {
        assistant: (text, key) => this.append(entry, "assistant", text, key),
        activity: (text) => this.append(entry, "activity", text),
        usage: (usage) => { entry.session.usage = usage; this.changed(); },
        request: (request) => this.ask(entry, request),
        ended: (reason) => {
          entry.session.status = "ended"; entry.session.detail = reason.slice(0, 500);
          entry.session.activeTurnId = undefined;
          this.clearRequests(id, "The harness ended");
          this.changed();
        },
      }, entry.abort.signal);
      if (!entry.abort.signal.aborted) {
        entry.session.status = "idle";
        entry.session.version = entry.adapter.version;
        entry.session.capabilities = entry.adapter.capabilities;
      }
    } catch (error) {
      entry.session.status = "error";
      entry.session.detail = error instanceof Error ? error.message.slice(0, 500) : "Harness startup failed";
    }
    this.changed();
    return id;
  }
  private append(entry: Entry, role: "user" | "assistant" | "activity" | "error", text: string, key?: string): void {
    const existing = key ? entry.session.messages.find((message) => message.id === entry.messageKeys.get(key)) : undefined;
    let message = existing;
    for (let offset = 0; offset < text.length;) {
      if (!message || message.text.length >= MAX_TEXT) {
        message = { id: randomUUID(), role, text: "", at: Date.now() };
        entry.session.messages.push(message);
        if (key) entry.messageKeys.set(key, message.id);
      }
      if (MAX_TEXT - message.text.length === 1 && /[\uD800-\uDBFF]/.test(text[offset]!) && /[\uDC00-\uDFFF]/.test(text[offset + 1] ?? "")) {
        message = undefined;
        continue;
      }
      let count = Math.min(MAX_TEXT - message.text.length, text.length - offset);
      if (count > 1 && /[\uD800-\uDBFF]/.test(text[offset + count - 1]!) && /[\uDC00-\uDFFF]/.test(text[offset + count] ?? "")) count--;
      message.text += text.slice(offset, offset + count);
      offset += count;
    }
    // ponytail: bounded 200-message/500KB window; add paged history before increasing these limits.
    while (entry.session.messages.length > 200 || Buffer.byteLength(JSON.stringify(entry.session.messages)) > 500_000) {
      const removed = entry.session.messages.shift()!;
      for (const [native, local] of entry.messageKeys) if (local === removed.id) entry.messageKeys.delete(native);
      entry.session.truncated = true;
    }
    entry.session.detail = role === "activity" || role === "error" ? text.slice(0, 500) : entry.session.detail;
    this.changed();
  }
  private ask(entry: Entry, value: Omit<PendingRequest, "id" | "expiresAt">): Promise<Answer> {
    if (entry.session.requests.length >= 16) return Promise.reject(new Error("Too many pending requests"));
    const request = requestSchema.parse({ ...value, id: randomUUID(), expiresAt: Date.now() + 600_000 });
    if (Buffer.byteLength(JSON.stringify(request)) > 128_000) return Promise.reject(new Error("Harness request exceeds the mobile request size limit"));
    entry.session.requests.push(request);
    entry.session.status = "waiting";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeRequest(request.id);
        reject(new Error("Developer response expired"));
      }, 600_000);
      this.pending.set(request.id, { sessionId: entry.session.id, request, resolve, reject, timer });
      this.changed();
    });
  }
  private removeRequest(id: string): Pending | undefined {
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(id);
    const session = this.sessions.get(pending.sessionId)!.session;
    session.requests = session.requests.filter((request) => request.id !== id);
    if (session.status === "waiting" && !session.requests.length) session.status = "running";
    this.changed();
    return pending;
  }
  private clearRequests(sessionId: string, reason: string): void {
    for (const [id, pending] of this.pending) {
      if (pending.sessionId === sessionId) this.removeRequest(id)?.reject(new Error(reason));
    }
  }
  snapshot(selected?: string): Snapshot {
    const summaries: SessionSummary[] = [...this.sessions.values()].map(({ session, interrupting }) => {
      const { messages, requests, truncated, ...summary } = session;
      void messages; void requests; void truncated;
      return { ...summary, capabilities: { ...summary.capabilities, send: summary.capabilities.send && !interrupting } };
    });
    const priority = { waiting: 0, running: 1, error: 2, connecting: 3, idle: 4, ended: 5 };
    summaries.sort((left, right) => priority[left.status] - priority[right.status]);
    const entry = selected ? this.sessions.get(selected) : undefined;
    const snapshot: Snapshot = { bootId: this.bootId, hostName: this.hostName, sessions: summaries,
      selected: entry ? { ...entry.session, messages: [], requests: [...entry.session.requests],
        capabilities: { ...entry.session.capabilities, send: entry.session.capabilities.send && !entry.interrupting } } : null,
      ...(this.notice ? { notice: this.notice.slice(0, 500) } : {}) };
    if (!entry || !snapshot.selected) return snapshot;
    const view = snapshot.selected;
    const budget = MAX_PLAINTEXT_BYTES - 4096;
    while (view.requests.length > 1 && Buffer.byteLength(JSON.stringify(snapshot)) > budget - MAX_TEXT * 4) {
      view.requests.pop();
      view.hiddenRequests = (view.hiddenRequests ?? 0) + 1;
    }
    let bytes = Buffer.byteLength(JSON.stringify(snapshot));
    for (let index = entry.session.messages.length - 1; index >= 0; index--) {
      const message = entry.session.messages[index]!;
      const size = Buffer.byteLength(JSON.stringify(message)) + 1;
      if (bytes + size > budget) { view.truncated = true; break; }
      view.messages.unshift(message);
      bytes += size;
    }
    return snapshot;
  }
  history(): Session[] { return [...this.sessions.values()].map((entry) => entry.session); }
  execute(input: unknown): Promise<Ack> {
    const command = commandSchema.parse(input);
    const rejected = (message: string): Ack => ({ type: "ack", commandId: command.id, status: "rejected", message: message.slice(0, 500) });
    if (command.bootId !== this.bootId) return Promise.resolve(rejected("Host restarted; reconcile before issuing controls"));
    if (command.expiresAt < Date.now() || command.expiresAt > Date.now() + 60_000) return Promise.resolve(rejected("Command expired or host clock changed; reconnect"));
    const fingerprint = createHash("sha256").update(JSON.stringify(command.action)).digest("hex");
    const previous = this.commands.get(command.id);
    if (previous) return previous.fingerprint === fingerprint ? previous.result : Promise.resolve(rejected("A command ID cannot be reused for different work"));
    for (const [id, cached] of this.commands) if (cached.done && cached.expires < Date.now()) this.commands.delete(id);
    if (this.commands.size >= 1024) return Promise.resolve(rejected("Command capacity reached; retry after outstanding commands expire"));
    const result = Promise.resolve().then(() => this.apply(command)).then((): Ack => ({
      type: "ack", commandId: command.id,
      status: command.action.action === "respond" ? "accepted" : "applied",
      message: command.action.action === "respond" ? "Response submitted; awaiting harness activity" : "Confirmed by the companion and harness",
    }), (error: unknown) => rejected(error instanceof Error ? error.message : "Command failed"));
    const cached = { fingerprint, expires: command.expiresAt, done: false, result };
    this.commands.set(command.id, cached);
    void result.then(() => { cached.done = true; });
    return cached.result;
  }
  private async apply(command: Command): Promise<void> {
    const action = command.action;
    if (action.action === "sync") {
      if (action.sessionId && !this.sessions.has(action.sessionId)) throw new Error("Session is no longer available on this host");
      return;
    }
    if (action.action === "delete") {
      const entry = this.sessions.get(action.sessionId);
      if (!entry) throw new Error("Session is no longer available");
      if (entry.session.status !== "ended") throw new Error("Only ended sessions can be deleted");
      this.sessions.delete(action.sessionId);
      this.changed();
      return;
    }
    if (action.action === "revoke") throw new Error("Revocation must be handled by the paired connection");
    const entry = this.sessions.get(action.sessionId);
    if (!entry?.adapter || ["ended", "connecting"].includes(entry.session.status)) throw new Error("This session is not connected");
    if (action.action === "respond") {
      const pending = this.pending.get(action.requestId);
      if (!pending || pending.sessionId !== action.sessionId || pending.request.expiresAt < Date.now()) throw new Error("Request expired or was already answered");
      if (pending.request.kind === "permission") {
        if (!pending.request.choices.some((choice) => choice.id === action.choiceId)) throw new Error("Invalid permission choice");
      } else {
        if (action.choiceId) {
          if (!pending.request.choices.some((choice) => choice.id === action.choiceId)) throw new Error("Invalid question action");
          this.removeRequest(action.requestId)!.resolve(action);
          return;
        }
        const answers = action.answers ?? {};
        if (Object.keys(answers).some((key) => !pending.request.fields.some((field) => field.name === key))) throw new Error("Unexpected answer field");
        for (const field of pending.request.fields) {
          const answer = answers[field.name];
          if (field.required && (answer === undefined || answer === "")) throw new Error(`Answer required: ${field.label}`);
          if (answer !== undefined && (field.kind === "boolean" ? typeof answer !== "boolean" : typeof answer !== "string")) throw new Error("Invalid answer type");
          if (field.kind === "choice" && answer !== undefined && !field.options.includes(String(answer))) throw new Error("Invalid answer option");
        }
      }
      this.removeRequest(action.requestId)!.resolve(action);
    } else if (action.action === "interrupt") {
      if (!entry.session.capabilities.interrupt) throw new Error("Interruption is not supported");
      if (entry.session.activeTurnId !== action.turnId) throw new Error("That turn ended; reconcile before interrupting different work");
      if (entry.interrupting) throw new Error("Interruption is already pending");
      entry.interrupting = true;
      this.changed();
      try { await entry.adapter.interrupt(); entry.session.detail = "Interruption confirmed"; }
      finally { entry.interrupting = false; this.changed(); }
    } else {
      if (this.notice) throw new Error(this.notice);
      if (!entry.session.capabilities.send || entry.interrupting || !["idle", "error"].includes(entry.session.status)) throw new Error("Wait for the active turn or its interruption to finish before sending a follow-up");
      entry.session.status = "running";
      entry.session.activeTurnId = randomUUID();
      entry.session.detail = "Instruction submitted; waiting for the harness";
      this.append(entry, "user", action.text);
      try { await entry.adapter.send(action.text); entry.session.detail = entry.interrupting ? "Turn stopped after interrupt request" : "Turn finished"; }
      catch (error) {
        if (!["ended"].includes(entry.session.status)) entry.session.status = "error";
        this.append(entry, "error", error instanceof Error ? error.message : "Harness failed");
        throw error;
      } finally {
        this.clearRequests(action.sessionId, "The turn ended");
        entry.session.activeTurnId = undefined;
        if (["running", "waiting"].includes(entry.session.status)) entry.session.status = "idle";
        this.changed();
      }
    }
  }
  stopSession(id: string): void {
    const entry = this.sessions.get(id);
    if (!entry) throw new Error("Session is no longer available");
    if (entry.session.status === "ended") return;
    entry.abort.abort();
    entry.adapter?.stop();
    this.clearRequests(id, "Companion stopped this managed session");
    entry.session.status = "ended";
    entry.session.detail = "Stopped from the companion";
    entry.session.activeTurnId = undefined;
    this.changed();
  }
  stop(): void {
    for (const id of this.sessions.keys()) this.stopSession(id);
  }
}
