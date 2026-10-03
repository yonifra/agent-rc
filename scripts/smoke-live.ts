import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type Ack, harnessSchema, identity, PhoneClient } from "@agent-rc/core";
import { createRelay } from "../packages/relay/src/server";
import { Controller } from "../packages/host/src/controller";
import { HostBridge, nodeSocketFactory } from "../packages/host/src/bridge";
import { newProfile } from "../packages/host/src/profile";
import { startHarness } from "../packages/host/src/harness";

const { values } = parseArgs({ options: { live: { type: "boolean" }, harness: { type: "string", default: "copilot" } } });
if (!values.live) throw new Error("Pass --live to permit synthetic prompts that consume provider credits");
const name = harnessSchema.parse(values.harness);
async function until(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 180_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Live harness check timed out");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
const cwd = await mkdtemp(join(tmpdir(), "agent-rc-live-"));
const relay = createRelay();
relay.server.listen(0, "127.0.0.1");
await once(relay.server, "listening");
const address = relay.server.address();
assert.ok(address && typeof address === "object");
let profile = newProfile("Live test host", `ws://127.0.0.1:${address.port}`);
let launches = 0;
const controller = new Controller("Live test host", (...args) => { launches++; return startHarness(...args); });
const bridge = new HostBridge(profile, controller, async (updated) => { profile = updated; }, (message) => console.error(message));
const acks = new Map<string, Ack>();
const phone = new PhoneClient(profile.pairing, identity(randomBytes), randomBytes, nodeSocketFactory,
  () => {}, (ack) => acks.set(ack.commandId, ack), async () => {});
try {
  const sessionId = await controller.add(name, cwd, "Synthetic live check");
  const summary = controller.snapshot().sessions[0]!;
  assert.equal(summary.status, "idle", summary.detail);
  bridge.start();
  phone.start();
  await until(() => phone.state.status === "online");
  phone.command({ action: "sync", sessionId });
  await until(() => phone.state.snapshot?.selected?.id === sessionId);
  for (const marker of ["AGENT_RC_CONNECTED", "AGENT_RC_RECONNECTED"]) {
    const command = phone.command({
      action: "send", sessionId,
      text: `Synthetic connection check: reply with exactly ${marker}. Do not inspect files, execute tools, or delegate.`,
    });
    await until(() => acks.has(command));
    assert.equal(acks.get(command)!.status, "applied", acks.get(command)!.message);
    await until(() => Boolean(phone.state.snapshot?.selected?.messages.some((message) =>
      message.role === "assistant" && message.text.includes(marker))));
    phone.stop();
    phone.start();
    await until(() => phone.state.status === "online" && phone.state.snapshot?.selected?.id === sessionId);
  }
  assert.equal(launches, 1);
  assert.equal(profile.phonePublicKey !== undefined, true);
  console.log(JSON.stringify({
    harness: name, version: summary.version,
    verified: ["encrypted pairing", "two real streamed replies", "phone reconnect", "one managed runtime launch"],
  }, null, 2));
} finally {
  phone.stop(); bridge.stop(); controller.stop();
  await relay.close();
  await rm(cwd, { recursive: true });
}
