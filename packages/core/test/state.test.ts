import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { type Snapshot, applySnapshotDelta, snapshotUpdate } from "../src/index";

// AC: Streaming must not repeatedly transfer the full history, and reconciliation preserves exact message order.
// Behavior: A text append becomes a small typed delta; backfilled history keeps its original order.
// @category: integration
// @dependency: shared snapshot protocol
// @complexity: medium
// ROI: 9
test("typed deltas reproduce the snapshot and keep streaming payloads bounded", () => {
  const session = {
    id: randomUUID(), name: "Project", harness: "copilot" as const, version: "test", status: "running" as const, detail: "",
    capabilities: { send: true, interrupt: true, permissions: true, questions: true, note: "test" },
  };
  const base: Snapshot = {
    bootId: randomUUID(), hostName: "Host", sessions: [session],
    selected: { ...session, truncated: false, requests: [], messages: [
      { id: randomUUID(), role: "user", text: "x".repeat(15_000), at: 1 },
      { id: randomUUID(), role: "assistant", text: "hello", at: 2 },
    ] },
  };
  const next = structuredClone(base);
  next.selected!.messages[1]!.text += " world";
  const update = snapshotUpdate(base, next);
  assert.equal(update?.type, "delta");
  if (update?.type !== "delta") throw new Error("Expected a delta");
  assert.ok(Buffer.byteLength(JSON.stringify(update)) < 1000);
  assert.deepEqual(applySnapshotDelta(base, update), next);
  const backfilled = structuredClone(next);
  backfilled.selected!.messages.unshift({ id: randomUUID(), role: "activity", text: "Earlier event", at: 0 });
  const second = snapshotUpdate(next, backfilled);
  assert.equal(second?.type, "delta");
  if (second?.type !== "delta") throw new Error("Expected backfill delta");
  assert.deepEqual(applySnapshotDelta(next, second), backfilled);
  assert.throws(() => applySnapshotDelta(base, { ...update, bootId: randomUUID() }));
  assert.throws(() => applySnapshotDelta(base, { type: "delta", bootId: base.bootId,
    selected: { id: session.id, append: [{ id: randomUUID(), text: "invalid" }] } }));
  assert.equal(snapshotUpdate(base, structuredClone(base)), undefined);
  assert.equal(snapshotUpdate(base, next, true)?.type, "snapshot");
});
