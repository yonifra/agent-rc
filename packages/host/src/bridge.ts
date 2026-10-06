import { randomBytes, timingSafeEqual } from "node:crypto";
import { WebSocket } from "ws";
import { z } from "zod";
import {
  type Ack, type HostEvent, type Snapshot, type SocketFactory, Sequence, boxSchema, commandSchema, open, phoneMessageSchema,
  seal, snapshotSchema, snapshotUpdate, token, tokenHash,
} from "@agent-rc/core";
import { Controller } from "./controller";
import { type HostProfile } from "./profile";

export const nodeSocketFactory: SocketFactory = (url, handlers) => {
  const socket = new WebSocket(url);
  socket.on("open", handlers.open);
  socket.on("message", (data) => handlers.message(data.toString()));
  socket.on("close", (code, reason) => handlers.close(code, reason.toString()));
  socket.on("error", handlers.error);
  return { send: (data) => socket.send(data), close: () => socket.close() };
};

const incomingSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("joined") }),
  z.object({ type: z.literal("box"), box: boxSchema }),
  z.object({ type: z.literal("peer"), role: z.string(), online: z.boolean() }),
  z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
]);
export class HostBridge {
  private socket?: WebSocket;
  private timer?: ReturnType<typeof setTimeout>;
  private flush?: ReturnType<typeof setTimeout>;
  private handshake?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private incoming: Promise<void> = Promise.resolve();
  private phoneNonce = "";
  private hostNonce = "";
  private sequence = new Sequence();
  private selected?: string;
  private unsubscribe: () => void;
  private knownStatuses = new Map<string, string>();
  private noticeSent = false;
  private queuedBytes = 0;
  private queuedFrames = 0;
  private previous?: Snapshot;
  private lastStateSent = 0;
  private forceSnapshot = false;
  private notices = new Set<"input" | "complete" | "failure">();
  constructor(
    private profile: HostProfile,
    private controller: Controller,
    private persist: (profile: HostProfile) => Promise<void>,
    private log: (message: string) => void = console.error,
    private connection: (status: "connecting" | "online" | "offline" | "revoked") => void = () => {},
  ) {
    if (profile.revoked) throw new Error("Pairing was revoked; reset pairing on the host before connecting");
    this.unsubscribe = controller.onChange(() => {
      this.notifyChanges();
      this.schedule();
    });
  }
  start(): void { this.connect(); }
  private connect(): void {
    if (this.stopped || this.profile.revoked) return;
    this.connection("connecting");
    const socket = new WebSocket(new URL("/relay", this.profile.pairing.relay), { maxPayload: 2_000_000 });
    this.socket = socket;
    this.phoneNonce = "";
    this.hostNonce = "";
    this.sequence = new Sequence();
    this.handshake = setTimeout(() => socket.close(1008, "Relay join timed out"), 10_000);
    socket.on("open", () => socket.send(JSON.stringify({
      type: "join", role: "host", roomId: this.profile.pairing.roomId,
      token: this.profile.hostToken, phoneTokenHash: tokenHash(this.profile.pairing.phoneToken),
    })));
    socket.on("message", (raw, binary) => {
      const text = raw.toString();
      if (binary || text.length > 2_000_000 || this.queuedBytes + text.length > 4_000_000 || this.queuedFrames >= 64) {
        this.log("Encrypted receive queue exceeded its limit");
        socket.close(1008, "Invalid or excessive encrypted input");
        return;
      }
      this.queuedBytes += text.length;
      this.queuedFrames++;
      this.incoming = this.incoming.then(async () => {
        if (this.socket !== socket || socket.readyState !== WebSocket.OPEN) return;
        await this.receive(JSON.parse(text), socket);
      }).catch((error: unknown) => {
        this.log(`Rejected host-channel input: ${error instanceof Error ? error.message : "Invalid message"}`);
        if (this.socket === socket) socket.close(1008, "Invalid encrypted channel message");
      }).finally(() => { this.queuedBytes -= text.length; this.queuedFrames--; });
    });
    socket.on("error", () => this.log("Could not connect to the relay"));
    socket.on("close", () => {
      clearTimeout(this.handshake);
      if (this.socket !== socket) return;
      this.phoneNonce = ""; this.hostNonce = "";
      this.connection(this.profile.revoked ? "revoked" : "offline");
      if (!this.stopped && !this.profile.revoked) this.timer = setTimeout(() => this.connect(), 3000);
    });
  }
  private raw(value: unknown): void {
    if (this.socket?.readyState !== WebSocket.OPEN) throw new Error("Relay is not connected");
    if (this.socket.bufferedAmount > 2_000_000) throw new Error("Relay is backpressured");
    this.socket.send(JSON.stringify(value));
  }
  private encrypted(value: unknown, recipient = this.profile.phonePublicKey): void {
    if (!recipient) throw new Error("No paired phone");
    this.raw({ type: "box", box: seal(this.profile.identity, recipient, value, randomBytes) });
  }
  private async receive(input: unknown, socket: WebSocket): Promise<void> {
    const frame = incomingSchema.parse(input);
    if (frame.type === "joined") {
      clearTimeout(this.handshake);
      this.connection("online");
      this.log("Companion connected to the relay");
      return;
    }
    if (frame.type === "error") {
      this.log(`Relay: ${frame.code}: ${frame.message.slice(0, 200)}`);
      return;
    }
    if (frame.type === "peer") {
      if (frame.role === "phone") { this.phoneNonce = ""; this.hostNonce = ""; }
      return;
    }
    if (this.profile.revoked) throw new Error("Pairing is revoked");
    const sender = frame.box.sender;
    if (this.profile.phonePublicKey && sender !== this.profile.phonePublicKey) {
      throw new Error("A different phone cannot reuse this pairing invitation");
    }
    const message = open(this.profile.identity, sender, frame.box, phoneMessageSchema);
    if (message.roomId !== this.profile.pairing.roomId) throw new Error("Cross-host message");
    if (message.type === "hello") {
      if (this.phoneNonce === message.phoneNonce) throw new Error("Replayed handshake");
      if (!this.profile.phonePublicKey) {
        if (!message.invite || !timingSafeEqual(Buffer.from(message.invite, "hex"), Buffer.from(this.profile.pairing.invite, "hex")) ||
            this.profile.pairing.expiresAt <= Date.now()) {
          this.encrypted({ version: 1, roomId: message.roomId, from: "host", type: "rejected",
            phoneNonce: message.phoneNonce, message: "Pairing invitation is invalid or expired" }, sender);
          return;
        }
        const claimed = { ...this.profile, phonePublicKey: sender };
        try { await this.persist(claimed); }
        catch (error) {
          this.stop();
          throw new Error(`Pairing persistence failed; remote access is suspended until the companion restarts: ${error instanceof Error ? error.message : "Keychain error"}`);
        }
        this.profile = claimed;
        this.log("Phone identity paired and saved");
      }
      if (socket !== this.socket || socket.readyState !== WebSocket.OPEN) return;
      this.phoneNonce = message.phoneNonce;
      this.hostNonce = token(randomBytes);
      this.sequence = new Sequence();
      const snapshot = this.controller.snapshot(this.selected);
      this.encrypted({
        version: 1, roomId: message.roomId, from: "host", type: "welcome",
        phoneNonce: this.phoneNonce, hostNonce: this.hostNonce, hostTime: Date.now(),
        snapshot,
      });
      this.previous = snapshotSchema.parse(snapshot);
      this.lastStateSent = Date.now();
      clearTimeout(this.flush); this.flush = undefined;
      if (this.notices.size) this.schedule();
      return;
    }
    if (!this.profile.phonePublicKey || !this.hostNonce ||
        message.phoneNonce !== this.phoneNonce || message.hostNonce !== this.hostNonce) {
      throw new Error("Stale channel; reconcile before applying controls");
    }
    this.sequence.accept(message.seq);
    const command = commandSchema.parse(message.command);
    if (command.action.action === "revoke") {
      if (command.bootId !== this.controller.bootId || command.expiresAt < Date.now() || command.expiresAt > Date.now() + 60_000) {
        this.event({ type: "ack", commandId: command.id, status: "rejected", message: "Stale revocation request; reconnect" });
        return;
      }
      const revoked = { ...this.profile, revoked: true };
      try { await this.persist(revoked); }
      catch {
        this.event({ type: "ack", commandId: command.id, status: "rejected", message: "Revocation could not be confirmed. Remote access is suspended; reset pairing on the host after checking Keychain." });
        this.log("Revocation persistence failed. Remote access suspended; explicitly reset pairing before restarting.");
        this.stop();
        return;
      }
      this.profile = revoked;
      this.event({ type: "revoked" });
      this.raw({ type: "revoke" });
      this.log("Phone access revoked");
      return;
    }
    // Do not block this receive queue on model work: interruption and approvals must remain actionable.
    const channel = this.hostNonce;
    this.controller.execute(command).then((ack: Ack) => {
      if (!this.stopped && channel === this.hostNonce && this.socket?.readyState === WebSocket.OPEN) {
        if (command.action.action === "sync" && ack.status === "applied") this.selected = command.action.sessionId;
        if (command.action.action === "sync") this.forceSnapshot = true;
        this.event(ack);
        this.schedule();
      }
    }).catch((error: unknown) => this.log(`Could not return command result: ${error instanceof Error ? error.message : "Transport failed"}`));
    this.schedule();
  }
  private event(event: HostEvent): void {
    if (!this.hostNonce || !this.phoneNonce) return;
    this.encrypted({
      version: 1, roomId: this.profile.pairing.roomId, from: "host", type: "event",
      phoneNonce: this.phoneNonce, hostNonce: this.hostNonce, seq: this.sequence.next(), event,
    });
  }
  private publish(): void {
    if (this.socket?.readyState !== WebSocket.OPEN || this.profile.revoked) return;
    try {
      if (this.hostNonce) {
        const snapshot = this.controller.snapshot(this.selected);
        const event = snapshotUpdate(this.previous, snapshot, this.forceSnapshot);
        if (event) {
          this.event(event);
          this.previous = snapshotSchema.parse(snapshot);
          this.lastStateSent = Date.now();
        }
        this.forceSnapshot = false;
      }
      for (const kind of this.notices) this.raw({ type: "notify", kind });
      this.notices.clear();
    } catch (error) {
      this.log(`Could not publish session state: ${error instanceof Error ? error.message : "Transport failed"}`);
      this.socket.close(1013, "State delivery failed");
    }
  }
  private schedule(): void {
    if (this.stopped || this.flush) return;
    this.flush = setTimeout(() => {
      this.flush = undefined;
      this.publish();
    }, Math.max(0, 500 - (Date.now() - this.lastStateSent)));
  }
  private notifyChanges(): void {
    const snapshot = this.controller.snapshot();
    for (const summary of snapshot.sessions) {
      const previous = this.knownStatuses.get(summary.id);
      this.knownStatuses.set(summary.id, summary.status);
      const kind = summary.status === "waiting" ? "input" :
        summary.status === "error" ? "failure" :
          summary.status === "idle" && ["running", "waiting"].includes(previous ?? "") ? "complete" : undefined;
      if (kind && previous !== summary.status) this.notices.add(kind);
    }
    if (snapshot.notice && !this.noticeSent && this.socket?.readyState === WebSocket.OPEN) {
      this.noticeSent = true;
      this.notices.add("failure");
    }
  }
  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer); clearTimeout(this.flush); clearTimeout(this.handshake);
    this.unsubscribe();
    this.socket?.close();
    this.connection(this.profile.revoked ? "revoked" : "offline");
  }
}
