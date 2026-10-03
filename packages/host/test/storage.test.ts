import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { randomUUID } from "node:crypto";
import type { Session } from "@agent-rc/core";
import { historyStore } from "../src/storage";

// AC: Endpoint history is private, atomic, and cannot be concurrently owned by two companions.
// Behavior: A profile lock excludes another writer; a saved snapshot survives reopen.
// @category: integration
// @dependency: local filesystem
// @complexity: low
// ROI: 8
test("private history persists and profile locks reject a second live writer", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-rc-storage-"));
  try {
    const store = await historyStore(directory, "test");
    assert.deepEqual(await store.load(), []);
    await assert.rejects(historyStore(directory, "test"), /locked/);
    const session: Session = {
      id: randomUUID(), name: "Persisted session", harness: "copilot", version: "test", status: "ended", detail: "",
      capabilities: { send: false, interrupt: false, permissions: false, questions: false, note: "Ended history" },
      messages: [{ id: randomUUID(), role: "user", text: "This conversation must survive reopen", at: 1 }],
      requests: [], truncated: false,
    };
    await store.save([session]);
    assert.equal((await stat(join(directory, "test.history.json"))).mode & 0o077, 0);
    assert.deepEqual(JSON.parse(await readFile(join(directory, "test.history.json"), "utf8")), [session]);
    await store.unlock();
    const reopened = await historyStore(directory, "test");
    assert.deepEqual(await reopened.load(), [session]);
    await reopened.unlock();
  } finally { await rm(directory, { recursive: true }); }
});
