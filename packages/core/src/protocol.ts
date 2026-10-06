import { z } from "zod";
import { boxSchema, tokenSchema } from "./crypto";

export const PROTOCOL_VERSION = 1;
export const MAX_TEXT = 16_000;
export const harnessSchema = z.enum(["copilot", "codex", "claude", "gemini"]);
export type HarnessName = z.infer<typeof harnessSchema>;
const id = z.string().uuid();
const label = z.string().min(1).max(200);
const text = z.string().max(MAX_TEXT);

export const relayUrlSchema = z.string().max(512).url().refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash && ["/", "/relay"].includes(url.pathname) &&
    (url.protocol === "wss:" || (url.protocol === "ws:" &&
      ["localhost", "127.0.0.1", "[::1]", "10.0.2.2"].includes(url.hostname)));
}, "Use wss:// for a hosted relay; ws:// is only allowed for local development");

export const pairingSchema = z.strictObject({
  version: z.literal(PROTOCOL_VERSION),
  roomId: tokenSchema,
  hostName: label,
  relay: relayUrlSchema,
  hostPublicKey: tokenSchema,
  invite: tokenSchema,
  phoneToken: tokenSchema,
  expiresAt: z.number().int().positive(),
});
export type Pairing = z.infer<typeof pairingSchema>;
export const joinSchema = z.discriminatedUnion("role", [
  z.strictObject({
    type: z.literal("join"), role: z.literal("host"), roomId: tokenSchema,
    token: tokenSchema, phoneTokenHash: tokenSchema,
  }),
  z.strictObject({
    type: z.literal("join"), role: z.literal("phone"), roomId: tokenSchema, token: tokenSchema,
  }),
]);
export const relayFrameSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("box"), box: boxSchema }),
  z.strictObject({ type: z.literal("notify"), kind: z.enum(["input", "complete", "failure"]) }),
  z.strictObject({
    type: z.literal("push"),
    token: z.string().regex(/^(?:ExponentPushToken|ExpoPushToken)\[[\w-]+\]$/).max(200).nullable(),
  }),
  z.strictObject({ type: z.literal("revoke") }),
]);

export const capabilitiesSchema = z.strictObject({
  send: z.boolean(),
  interrupt: z.boolean(),
  permissions: z.boolean(),
  questions: z.boolean(),
  note: z.string().max(500),
});
export type Capabilities = z.infer<typeof capabilitiesSchema>;

export const messageSchema = z.strictObject({
  id, role: z.enum(["user", "assistant", "activity", "error"]), text,
  at: z.number().int().nonnegative(),
});
export type Message = z.infer<typeof messageSchema>;

export const usageSchema = z.strictObject({
  totalTokens: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  contextWindow: z.number().int().positive().optional(),
  cost: z.strictObject({
    amount: z.number().nonnegative(),
    currency: z.string().regex(/^[A-Z]{3}$/),
  }).optional(),
});
export type Usage = z.infer<typeof usageSchema>;

export const requestSchema = z.strictObject({
  id,
  kind: z.enum(["permission", "question"]),
  title: text,
  expiresAt: z.number().int().positive(),
  choices: z.array(z.strictObject({ id: label, label, kind: z.string().max(40) })).max(20),
  fields: z.array(z.strictObject({
    name: label, label, required: z.boolean(),
    kind: z.enum(["text", "boolean", "choice"]),
    options: z.array(label).max(30),
  })).max(10),
}).refine((request) => request.kind === "permission" ? request.choices.length > 0 : request.fields.length > 0,
  "A request must contain permission choices or question fields");
export type PendingRequest = z.infer<typeof requestSchema>;
export function autoApprovalChoice(request: PendingRequest): string | undefined {
  if (request.kind !== "permission") return;
  return request.choices.find((choice) => choice.kind === "allow_once")?.id ??
    request.choices.find((choice) => choice.kind === "allow_always")?.id;
}

export const summarySchema = z.strictObject({
  id, name: label, harness: harnessSchema, version: z.string().max(200),
  status: z.enum(["connecting", "idle", "running", "waiting", "ended", "error"]),
  capabilities: capabilitiesSchema, detail: z.string().max(500),
  activeTurnId: id.optional(),
  usage: usageSchema.optional(),
});
export type SessionSummary = z.infer<typeof summarySchema>;
export const sessionSchema = summarySchema.extend({
  messages: z.array(messageSchema).max(200),
  requests: z.array(requestSchema).max(16),
  truncated: z.boolean(),
  hiddenRequests: z.number().int().nonnegative().optional(),
});
export type Session = z.infer<typeof sessionSchema>;
export const sessionMetadataSchema = sessionSchema.omit({ messages: true });
export const snapshotSchema = z.strictObject({
  bootId: id, hostName: label,
  sessions: z.array(summarySchema).max(32),
  selected: sessionSchema.nullable(),
  notice: z.string().max(500).optional(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

export const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("sync"), sessionId: id.optional() }),
  z.strictObject({ action: z.literal("send"), sessionId: id, text: text.min(1).refine((v) => v.trim().length > 0) }),
  z.strictObject({ action: z.literal("interrupt"), sessionId: id, turnId: id }),
  z.strictObject({ action: z.literal("delete"), sessionId: id }),
  z.strictObject({
    action: z.literal("respond"), sessionId: id, requestId: id,
    choiceId: label.optional(),
    answers: z.record(z.string().max(200), z.union([text, z.boolean()])).optional(),
  }),
  z.strictObject({ action: z.literal("revoke") }),
]);
export type Action = z.infer<typeof actionSchema>;
export const commandSchema = z.strictObject({
  id, bootId: id, expiresAt: z.number().int().positive(), action: actionSchema,
});
export type Command = z.infer<typeof commandSchema>;
export const ackSchema = z.strictObject({
  type: z.literal("ack"), commandId: id,
  status: z.enum(["accepted", "applied", "rejected"]),
  message: z.string().max(500),
});
export type Ack = z.infer<typeof ackSchema>;
export const deltaSchema = z.strictObject({
  type: z.literal("delta"),
  bootId: id,
  sessions: z.array(summarySchema).max(32).optional(),
  notice: z.string().max(500).nullable().optional(),
  selected: z.strictObject({
    id,
    metadata: sessionMetadataSchema.optional(),
    order: z.array(id).max(200).optional(),
    upsert: z.array(messageSchema).max(200).optional(),
    append: z.array(z.strictObject({ id, text })).max(200).optional(),
  }).optional(),
});
export type SnapshotDelta = z.infer<typeof deltaSchema>;
export const eventSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("snapshot"), snapshot: snapshotSchema }),
  deltaSchema,
  ackSchema,
  z.strictObject({ type: z.literal("revoked") }),
]);
export type HostEvent = z.infer<typeof eventSchema>;

const scope = { version: z.literal(PROTOCOL_VERSION), roomId: tokenSchema };
export const phoneMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...scope, from: z.literal("phone"), type: z.literal("hello"),
    phoneNonce: tokenSchema, invite: tokenSchema.optional(),
  }),
  z.strictObject({
    ...scope, from: z.literal("phone"), type: z.literal("command"),
    phoneNonce: tokenSchema, hostNonce: tokenSchema,
    seq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    command: commandSchema,
  }),
]);
export type PhoneMessage = z.infer<typeof phoneMessageSchema>;
export const hostMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...scope, from: z.literal("host"), type: z.literal("welcome"),
    phoneNonce: tokenSchema, hostNonce: tokenSchema, hostTime: z.number().int(), snapshot: snapshotSchema,
  }),
  z.strictObject({
    ...scope, from: z.literal("host"), type: z.literal("rejected"),
    phoneNonce: tokenSchema, message: z.string().max(500),
  }),
  z.strictObject({
    ...scope, from: z.literal("host"), type: z.literal("event"),
    phoneNonce: tokenSchema, hostNonce: tokenSchema,
    seq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    event: eventSchema,
  }),
]);
export type HostMessage = z.infer<typeof hostMessageSchema>;

export class Sequence {
  private received = 0;
  private sent = 0;
  next(): number {
    if (this.sent === Number.MAX_SAFE_INTEGER) throw new Error("Channel sequence exhausted; reconnect");
    return ++this.sent;
  }
  accept(value: number): void {
    if (value !== this.received + 1) throw new Error("Replayed or out-of-order message; reconnect");
    this.received = value;
  }
}
