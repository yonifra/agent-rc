import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { type Action, type Command, MAX_TEXT, MAX_PLAINTEXT_BYTES, sessionSchema } from "@agent-rc/core";
import { Controller } from "../src/controller";
import { type HarnessEvents } from "../src/harness";

// AC: Duplicate/stale controls cannot execute twice or answer another request; local and remote actions share state.
// Behavior: A controlled harness asks permission, receives one answer, and rejects replays and stale boot IDs.
// @category: integration
// @dependency: companion controller and harness contract
// @complexity: medium
// ROI: 10
test("controller enforces command identity, request scope, failure state and bounded Unicode history", async () => {
  let calls = 0;
  let hooks!: HarnessEvents;
  const controller = new Controller("Test host", async (_name, _cwd, events) => {
    hooks = events;
    return {
      version: "test", capabilities: { send: true, interrupt: true, permissions: true, questions: true, note: "Test boundary" },
      async send(text) {
        calls++;
        if (text === "ask") await events.request({
          kind: "permission", title: "Write the test file?", fields: [],
          choices: [{ id: "deny", label: "Deny", kind: "reject_once" }],
        });
        if (text === "fail") throw new Error("Provider unavailable");
        events.assistant("answer", randomUUID());
      },
      async interrupt() {},
      stop() {},
    };
  });
  const id = await controller.add("copilot", "/test", "Session");
  const command = (action: Action): Command => ({ id: randomUUID(), bootId: controller.bootId, expiresAt: Date.now() + 30_000, action });
  try {
    const send = command({ action: "send", sessionId: id, text: "hello" });
    const [first, duplicate] = await Promise.all([controller.execute(send), controller.execute(send)]);
    assert.equal(first.status, "applied");
    assert.deepEqual(duplicate, first);
    assert.equal(calls, 1);
    hooks.usage({ inputTokens: 20, outputTokens: 5, totalTokens: 25 });
    assert.equal(controller.snapshot(id).selected?.usage?.totalTokens, 25);
    assert.equal((await controller.execute({ ...send, action: { ...send.action, text: "changed" } })).status, "rejected");
    assert.equal((await controller.execute({ ...command({ action: "send", sessionId: id, text: "stale" }), bootId: randomUUID() })).status, "rejected");
    assert.equal((await controller.execute({ ...command({ action: "send", sessionId: id, text: "expired" }), expiresAt: Date.now() - 1 })).status, "rejected");
    const asked = new Promise<void>((resolve) => {
      const unsubscribe = controller.onChange(() => {
        if (controller.snapshot(id).selected?.requests.length) { unsubscribe(); resolve(); }
      });
    });
    const pending = controller.execute(command({ action: "send", sessionId: id, text: "ask" }));
    await asked;
    const request = controller.snapshot(id).selected!.requests[0]!;
    assert.equal((await controller.execute(command({ action: "interrupt", sessionId: id, turnId: randomUUID() }))).status, "rejected");
    assert.equal((await controller.execute(command({ action: "respond", sessionId: randomUUID(), requestId: request.id, choiceId: "deny" }))).status, "rejected");
    assert.equal((await controller.execute(command({ action: "respond", sessionId: id, requestId: request.id, choiceId: "allow" }))).status, "rejected");
    assert.equal((await controller.execute(command({ action: "respond", sessionId: id, requestId: request.id, choiceId: "deny" }))).status, "accepted");
    await pending;
    assert.equal((await controller.execute(command({ action: "respond", sessionId: id, requestId: request.id, choiceId: "deny" }))).status, "rejected");
    assert.equal((await controller.execute(command({ action: "send", sessionId: id, text: "fail" }))).status, "rejected");
    assert.equal(controller.snapshot(id).selected!.status, "error");
    const stream = randomUUID();
    hooks.assistant("x".repeat(MAX_TEXT - 1), stream);
    hooks.assistant("\uD83D\uDE00", stream);
    const detail = controller.snapshot(id).selected!;
    sessionSchema.parse(detail);
    assert.ok(detail.messages.at(-1)!.text.includes("\uD83D\uDE00"));
    for (let i = 0; i < 205; i++) hooks.activity(`activity ${i}`);
    assert.ok(controller.snapshot(id).selected!.messages.length <= 200);
    assert.equal(controller.snapshot(id).selected!.truncated, true);
    for (let i = 0; i < 40; i++) hooks.assistant("x".repeat(MAX_TEXT), randomUUID());
    const requests = Array.from({ length: 16 }, () => hooks.request({
      kind: "permission", title: "x".repeat(MAX_TEXT), fields: [],
      choices: [{ id: "deny", label: "Deny", kind: "reject_once" }],
    }).catch(() => undefined));
    assert.ok(Buffer.byteLength(JSON.stringify(controller.snapshot(id))) <= MAX_PLAINTEXT_BYTES - 4096);
    controller.stop();
    await Promise.all(requests);
  } finally { controller.stop(); }
});

// AC: Stopping one native-app session cannot terminate another or leave stopped controls actionable.
// Behavior: Stop a selected session twice -> one adapter stop, ended state, rejected follow-up and untouched peer.
// @category: core-functionality
// @dependency: controller with fixture adapters
// @complexity: low
// ROI: 9
test("stopping one managed session is scoped and idempotent", async () => {
  const stopped: string[] = [];
  const controller = new Controller("Desktop host", async (_name, cwd) => ({
    version: "fixture",
    capabilities: { send: true, interrupt: false, permissions: false, questions: false, note: "Fixture" },
    async send() {}, async interrupt() {}, stop() { stopped.push(cwd); },
  }));
  const first = await controller.add("copilot", "/first", "First");
  const second = await controller.add("copilot", "/second", "Second");
  try {
    controller.stopSession(first);
    controller.stopSession(first);
    assert.deepEqual(stopped, ["/first"]);
    assert.equal(controller.snapshot(first).selected?.status, "ended");
    assert.equal(controller.snapshot(second).selected?.status, "idle");
    const ack = await controller.execute({
      id: randomUUID(), bootId: controller.bootId, expiresAt: Date.now() + 30_000,
      action: { action: "send", sessionId: first, text: "Do not run" },
    });
    assert.equal(ack.status, "rejected");
    assert.equal((await controller.execute({
      id: randomUUID(), bootId: controller.bootId, expiresAt: Date.now() + 30_000,
      action: { action: "delete", sessionId: second },
    })).status, "rejected");
    assert.equal((await controller.execute({
      id: randomUUID(), bootId: controller.bootId, expiresAt: Date.now() + 30_000,
      action: { action: "delete", sessionId: first },
    })).status, "applied");
    assert.equal(controller.snapshot().sessions.some((session) => session.id === first), false);
    assert.throws(() => controller.stopSession(randomUUID()), /no longer available/);
  } finally { controller.stop(); }
  assert.deepEqual(stopped, ["/first", "/second"]);
});
