import { z } from "zod";
import { type Identity, type RandomBytes, open, seal, token } from "./crypto";
import { applySnapshotDelta } from "./state";
import {
  type Ack, type Action, type Command, type Pairing, type Snapshot, Sequence,
  commandSchema, hostMessageSchema, pairingSchema, PROTOCOL_VERSION,
} from "./protocol";

export type SocketFactory = (url: string, handlers: {
  open(): void; message(data: string): void; close(code: number, reason: string): void; error(): void;
}) => { send(data: string): void; close(): void };
export type PhoneState = {
  status: "offline" | "connecting" | "online" | "error" | "revoked";
  snapshot?: Snapshot; error?: string; notifications: boolean;
};

export function parsePairing(code: string, now = Date.now()): Pairing {
  if (code.length > 4096) throw new Error("Pairing code is too long");
  const pairing = pairingSchema.parse(JSON.parse(code));
  if (pairing.expiresAt <= now) throw new Error("Pairing invitation expired; generate a fresh code on the host");
  return pairing;
}

const relayMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("joined") }),
  z.object({ type: z.literal("box"), box: z.unknown() }),
  z.object({ type: z.literal("error"), code: z.string(), message: z.string().max(500) }),
  z.object({ type: z.literal("peer"), role: z.enum(["phone", "host"]), online: z.boolean() }),
  z.object({ type: z.literal("pushConfigured"), enabled: z.boolean() }),
]);

export class PhoneClient {
  state: PhoneState = { status: "offline", notifications: false };
  private socket?: ReturnType<SocketFactory>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private handshake?: ReturnType<typeof setTimeout>;
  private running = false;
  private generation = 0;
  private attempts = 0;
  private phoneNonce = "";
  private hostNonce = "";
  private sequence = new Sequence();
  private selected?: string;
  private pushToken?: string;
  private incoming: Promise<void> = Promise.resolve();
  private clockOffset = 0;
  private commands = new Map<string, Command>();
  private queuedBytes = 0;
  private queuedFrames = 0;
  now(): number { return Date.now() + this.clockOffset; }
  constructor(
    readonly pairing: Pairing,
    private own: Identity,
    private random: RandomBytes,
    private factory: SocketFactory,
    private changed: (state: PhoneState) => void,
    private acknowledged: (ack: Ack) => void,
    private trusted: () => Promise<void>,
    initialPushToken?: string,
  ) { this.pushToken = initialPushToken; }

  private update(patch: Partial<PhoneState>): void {
    this.state = { ...this.state, ...patch };
    this.changed(this.state);
  }
  start(): void {
    if (this.running) return;
    this.running = true;
    this.attemptConnection();
  }
  stop(): void {
    this.running = false;
    ++this.generation;
    clearTimeout(this.retryTimer);
    clearTimeout(this.handshake);
    this.socket?.close();
    this.update({ status: "offline" });
  }
  private connect(): void {
    const generation = ++this.generation;
    this.phoneNonce = token(this.random);
    this.hostNonce = "";
    this.sequence = new Sequence();
    this.update({ status: "connecting", error: undefined, notifications: false });
    this.handshake = setTimeout(() => {
      this.update({ error: "Host handshake timed out; reconnecting" });
      this.socket?.close();
    }, 15_000);
    this.socket = this.factory(new URL("/relay", this.pairing.relay).toString(), {
      open: () => {
        if (generation !== this.generation) return;
        this.socket?.send(JSON.stringify({
          type: "join", role: "phone", roomId: this.pairing.roomId, token: this.pairing.phoneToken,
        }));
      },
      message: (data) => {
        if (generation !== this.generation) return;
        if (data.length > 2_000_000 || this.queuedBytes + data.length > 4_000_000 || this.queuedFrames >= 64) {
          this.update({ status: "error", error: "Encrypted receive queue exceeded its limit" });
          this.socket?.close();
          return;
        }
        this.queuedBytes += data.length;
        this.queuedFrames++;
        this.incoming = this.incoming.then(async () => {
          if (generation === this.generation) await this.receive(data, generation);
        }).catch((error: unknown) => {
          if (generation !== this.generation) return;
          this.update({ status: "error", error: error instanceof Error ? error.message : "Invalid host response" });
          this.socket?.close();
        }).finally(() => { this.queuedBytes -= data.length; this.queuedFrames--; });
      },
      error: () => {
        if (generation === this.generation) this.update({ error: "Relay connection failed" });
      },
      close: (code, reason) => {
        if (generation !== this.generation) return;
        ++this.generation;
        clearTimeout(this.handshake);
        this.hostNonce = "";
        // Relay close reasons are not authenticated revocation; only encrypted host events are authoritative.
        this.update({ status: "offline", notifications: false, error: reason || this.state.error || `Disconnected (${code})` });
        if (this.running) {
          const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.attempts++, 5));
          this.retryTimer = setTimeout(() => this.attemptConnection(), delay);
        }
      },
    });
  }
  private attemptConnection(): void {
    try { this.connect(); }
    catch (failure) {
      this.running = false;
      clearTimeout(this.handshake);
      ++this.generation;
      this.socket?.close();
      this.update({ status: "error", error: failure instanceof Error ? failure.message : "Secure connection unavailable" });
    }
  }
  private async receive(data: string, generation: number): Promise<void> {
    if (data.length > 2_000_000) throw new Error("Relay frame too large");
    const frame = relayMessage.parse(JSON.parse(data));
    if (frame.type === "joined") {
      this.sendEncrypted({
        version: PROTOCOL_VERSION, roomId: this.pairing.roomId, from: "phone",
        type: "hello", phoneNonce: this.phoneNonce, invite: this.pairing.invite,
      });
    } else if (frame.type === "error") {
      this.update({ error: frame.message });
      if (["PUSH_FAILED", "PUSH_UNAVAILABLE"].includes(frame.code)) this.update({ notifications: false });
      if (["HOST_OFFLINE", "PEER_OFFLINE"].includes(frame.code)) this.socket?.close();
    } else if (frame.type === "peer") {
      if (frame.role === "host") this.socket?.close();
    } else if (frame.type === "pushConfigured") {
      this.update({ notifications: frame.enabled });
    } else {
      const message = open(this.own, this.pairing.hostPublicKey, frame.box, hostMessageSchema);
      if (message.roomId !== this.pairing.roomId || message.phoneNonce !== this.phoneNonce) {
        throw new Error("Stale or cross-host encrypted message");
      }
      if (message.type === "rejected") throw new Error(message.message);
      if (message.type === "welcome") {
        if (this.hostNonce) throw new Error("Duplicate host handshake");
        this.hostNonce = message.hostNonce;
        this.clockOffset = message.hostTime - Date.now();
        clearTimeout(this.handshake);
        await this.trusted();
        if (generation !== this.generation) return;
        this.attempts = 0;
        this.update({ status: "online", snapshot: message.snapshot, error: undefined });
        if (this.selected) this.command({ action: "sync", sessionId: this.selected });
        if (this.pushToken) this.setPushToken(this.pushToken);
      } else {
        if (!this.hostNonce || message.hostNonce !== this.hostNonce) throw new Error("Stale host channel");
        this.sequence.accept(message.seq);
        if (message.event.type === "snapshot") this.update({ snapshot: message.event.snapshot });
        else if (message.event.type === "delta") {
          if (!this.state.snapshot) throw new Error("Cannot apply an update before reconciliation");
          this.update({ snapshot: applySnapshotDelta(this.state.snapshot, message.event) });
        }
        else if (message.event.type === "ack") this.acknowledged(message.event);
        else {
          this.stop();
          this.update({ status: "revoked", error: "This phone was revoked by the host" });
        }
      }
    }
  }
  private sendEncrypted(body: unknown): void {
    if (!this.socket) throw new Error("Not connected");
    this.socket.send(JSON.stringify({
      type: "box", box: seal(this.own, this.pairing.hostPublicKey, body, this.random),
    }));
  }
  command(action: Action): string {
    if (this.state.status !== "online" || !this.state.snapshot || !this.hostNonce) {
      throw new Error("Reconnect to authoritative host state before sending controls");
    }
    const command = commandSchema.parse({
      id: uuid(this.random), bootId: this.state.snapshot.bootId, expiresAt: this.now() + 30_000, action,
    });
    for (const [id, previous] of this.commands) if (previous.expiresAt < this.now() - 3_600_000) this.commands.delete(id);
    if (this.commands.size >= 1024) throw new Error("Recent command limit reached; wait before issuing more controls");
    this.commands.set(command.id, command);
    if (action.action === "sync") this.selected = action.sessionId;
    this.deliver(command);
    return command.id;
  }
  retry(commandId: string): void {
    const command = this.commands.get(commandId);
    if (!command) throw new Error("Unknown command; reconcile rather than recreating its identity");
    this.deliver(command);
  }
  private deliver(command: Command): void {
    if (this.state.status !== "online" || !this.hostNonce) throw new Error("Reconnect before retrying");
    this.sendEncrypted({
      version: PROTOCOL_VERSION, roomId: this.pairing.roomId, from: "phone", type: "command",
      phoneNonce: this.phoneNonce, hostNonce: this.hostNonce, seq: this.sequence.next(),
      command,
    });
  }
  setPushToken(value?: string): void {
    this.pushToken = value;
    if (this.state.status !== "online") throw new Error("Connect to the host before changing notifications");
    this.socket?.send(JSON.stringify({ type: "push", token: value ?? null }));
  }
}

export function uuid(random: RandomBytes): string {
  const bytes = random(16);
  if (bytes.length !== 16) throw new Error("Invalid random source");
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const value = Array.from(bytes, (v) => v.toString(16).padStart(2, "0")).join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}
