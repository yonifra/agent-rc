import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { type Ack, identity, PhoneClient } from "@agent-rc/core";
import { createRelay } from "../../relay/src/server";
import { Controller } from "../src/controller";
import { HostBridge, nodeSocketFactory } from "../src/bridge";
import { newProfile } from "../src/profile";

async function until(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 8000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Encrypted connection condition timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// AC: Phone suspension preserves the same host session, and revocation rejects the old identity.
// Behavior: The shared mobile client pairs, sends encrypted work, reconnects and revokes its access.
// @category: e2e
// @dependency: phone protocol, relay, companion; controlled harness boundary
// @complexity: high
// ROI: 8
test("pairing, encrypted instructions, reconnect and durable revocation work through the real relay", async () => {
  const relay = createRelay();
  relay.server.listen(0, "127.0.0.1");
  await once(relay.server, "listening");
  const address = relay.server.address();
  assert.ok(address && typeof address === "object");
  let profile = newProfile("Integration host", `ws://127.0.0.1:${address.port}`);
  let launches = 0;
  let sends = 0;
  const controller = new Controller("Integration host", async (_name, _cwd, events) => {
    launches++;
    return {
      version: "test", capabilities: { send: true, interrupt: true, permissions: true, questions: false, note: "Test harness" },
      async send(text) { sends++; events.assistant(`Received: ${text}`, "reply"); },
      async interrupt() {}, stop() {},
    };
  });
  const sessionId = await controller.add("copilot", "/test", "Project");
  const bridge = new HostBridge(profile, controller, async (updated) => { profile = updated; }, () => {});
  const phoneIdentity = identity(randomBytes);
  const acks = new Map<string, Ack>();
  let trusted = false;
  const phone = new PhoneClient(profile.pairing, phoneIdentity, randomBytes, nodeSocketFactory,
    () => {}, (ack) => acks.set(ack.commandId, ack), async () => { trusted = true; });
  try {
    bridge.start();
    phone.start();
    await until(() => phone.state.status === "online");
    assert.equal(trusted, true);
    assert.equal(profile.phonePublicKey, phoneIdentity.publicKey);
    const select = phone.command({ action: "sync", sessionId });
    await until(() => acks.has(select) && phone.state.snapshot?.selected?.id === sessionId);
    const sent = phone.command({ action: "send", sessionId, text: "private instruction" });
    await until(() => acks.get(sent)?.status === "applied");
    await until(() => Boolean(phone.state.snapshot?.selected?.messages.some((message) => message.text === "Received: private instruction")));
    phone.stop();
    phone.start();
    await until(() => phone.state.status === "online" && phone.state.snapshot?.selected?.id === sessionId);
    acks.delete(sent);
    phone.retry(sent);
    await until(() => acks.has(sent));
    assert.equal(sends, 1);
    assert.equal(launches, 1);
    phone.command({ action: "revoke" });
    await until(() => phone.state.status === "revoked");
    assert.equal(profile.revoked, true);
    assert.throws(() => new HostBridge(profile, controller, async () => {}), /revoked/);
  } finally {
    phone.stop(); bridge.stop(); controller.stop();
    await relay.close();
  }
});
