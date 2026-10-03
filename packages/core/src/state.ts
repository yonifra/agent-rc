import { type HostEvent, type Session, type Snapshot, type SnapshotDelta, snapshotSchema } from "./protocol";
import { MAX_PLAINTEXT_BYTES } from "./crypto";

const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const metadata = ({ messages, ...rest }: Session) => rest;

export function snapshotUpdate(previous: Snapshot | undefined, next: Snapshot, force = false): HostEvent | undefined {
  const full: HostEvent = { type: "snapshot", snapshot: next };
  if (force || !previous || previous.bootId !== next.bootId || previous.selected?.id !== next.selected?.id) return full;
  const delta: SnapshotDelta = { type: "delta", bootId: next.bootId };
  if (!equal(previous.sessions, next.sessions)) delta.sessions = next.sessions;
  if (previous.notice !== next.notice) delta.notice = next.notice ?? null;
  if (previous.selected && next.selected) {
    const old = previous.selected;
    const current = next.selected;
    const change: NonNullable<SnapshotDelta["selected"]> = { id: current.id };
    if (!equal(metadata(old), metadata(current))) change.metadata = metadata(current);
    const oldOrder = old.messages.map((message) => message.id);
    const order = current.messages.map((message) => message.id);
    if (!equal(oldOrder, order)) change.order = order;
    const oldMessages = new Map(old.messages.map((message) => [message.id, message]));
    for (const message of current.messages) {
      const before = oldMessages.get(message.id);
      if (before && before.role === message.role && before.at === message.at && message.text.startsWith(before.text)) {
        const text = message.text.slice(before.text.length);
        if (text) (change.append ??= []).push({ id: message.id, text });
      } else if (!equal(before, message)) (change.upsert ??= []).push(message);
    }
    if (Object.keys(change).length > 1) delta.selected = change;
  }
  if (Object.keys(delta).length === 2) return;
  const bytes = new TextEncoder().encode(JSON.stringify(delta)).length;
  return bytes > MAX_PLAINTEXT_BYTES - 4096 || bytes >= new TextEncoder().encode(JSON.stringify(full)).length ? full : delta;
}

export function applySnapshotDelta(previous: Snapshot, delta: SnapshotDelta): Snapshot {
  if (delta.bootId !== previous.bootId) throw new Error("Host runtime changed; reconcile before applying updates");
  const next = { ...previous, sessions: delta.sessions ?? previous.sessions };
  if (delta.notice === null) delete next.notice;
  else if (delta.notice !== undefined) next.notice = delta.notice;
  if (delta.selected) {
    const change = delta.selected;
    const current = previous.selected;
    if (!current || current.id !== change.id || (change.metadata && change.metadata.id !== change.id)) throw new Error("Update refers to another selected session");
    const messages = new Map(current.messages.map((message) => [message.id, message]));
    const changed = new Set<string>();
    for (const message of change.upsert ?? []) {
      if (changed.has(message.id)) throw new Error("Duplicate message update");
      changed.add(message.id);
      messages.set(message.id, message);
    }
    for (const append of change.append ?? []) {
      const message = messages.get(append.id);
      if (!message || changed.has(append.id)) throw new Error("Unknown or conflicting append target");
      changed.add(append.id);
      messages.set(append.id, { ...message, text: message.text + append.text });
    }
    const order = change.order ?? current.messages.map((message) => message.id);
    if (new Set(order).size !== order.length) throw new Error("Duplicate message identity");
    const ordered = order.map((id) => {
      const message = messages.get(id);
      if (!message) throw new Error("Incomplete message update; reconcile");
      return message;
    });
    if (!change.order && messages.size !== ordered.length) throw new Error("New messages require an explicit order");
    next.selected = { ...current, ...change.metadata, messages: ordered };
  }
  return snapshotSchema.parse(next);
}
