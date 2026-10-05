import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { type Ack, identity, PhoneClient, relayUrlSchema } from "@agent-rc/core";
import { Controller } from "../packages/host/src/controller";
import { HostBridge, nodeSocketFactory } from "../packages/host/src/bridge";
import { decodeProfile, newProfile } from "../packages/host/src/profile";
import { verifyRelay } from "./wireless";

export async function waitForRelay(
  relay: string,
  signal: AbortSignal,
  log: (message: string) => void,
  probe = verifyRelay,
): Promise<void> {
  const address = new URL(relayUrlSchema.parse(relay));
  address.protocol = address.protocol === "wss:" ? "https:" : "http:";
  while (true) {
    signal.throwIfAborted();
    try {
      await probe(address.toString(), signal);
      return;
    } catch (error) {
      signal.throwIfAborted();
      log(`Relay not ready; retrying: ${error instanceof Error ? error.message : String(error)}`);
    }
    await delay(3000, undefined, { signal });
  }
}

export async function smokeRelay(
  relay: string,
  signal: AbortSignal,
  log: (message: string) => void = console.error,
) {
  await waitForRelay(relay, signal, log);
  let profile = newProfile("Synthetic hosted relay check", relay);
  let saved = JSON.stringify(profile);
  let launches = 0;
  let sends = 0;
  const controller = new Controller(profile.pairing.hostName, async (_name, _cwd, events) => {
    launches++;
    return {
      version: "synthetic-relay-check",
      capabilities: { send: true, interrupt: false, permissions: false, questions: false, note: "Synthetic connectivity check" },
      async send(text) { sends++; events.assistant(`Echo: ${text}`, `reply-${sends}`); },
      async interrupt() { throw new Error("Synthetic relay check does not support interruption"); },
      stop() {},
    };
  });
  const persist = async (updated: typeof profile) => { saved = JSON.stringify(updated); profile = updated; };
  let bridge = new HostBridge(profile, controller, persist, log);
  const own = identity(randomBytes);
  const acks = new Map<string, Ack>();
  const phone = new PhoneClient(profile.pairing, own, randomBytes, nodeSocketFactory,
    () => {}, (ack) => acks.set(ack.commandId, ack), async () => {});
  async function until(check: () => boolean) {
    while (!check()) {
      signal.throwIfAborted();
      if (phone.state.status === "error" || phone.state.status === "revoked") {
        throw new Error(phone.state.error ?? `Phone entered ${phone.state.status}`);
      }
      await delay(25, undefined, { signal });
    }
  }
  try {
    const sessionId = await controller.add("copilot", "/synthetic", "Synthetic project");
    bridge.start();
    phone.start();
    await until(() => phone.state.status === "online");
    assert.equal(profile.phonePublicKey, own.publicKey);
    phone.command({ action: "sync", sessionId });
    await until(() => phone.state.snapshot?.selected?.id === sessionId);
    const sent = phone.command({ action: "send", sessionId, text: "AGENT_RC_CONNECTED" });
    await until(() => acks.has(sent));
    assert.equal(acks.get(sent)?.status, "applied", acks.get(sent)?.message);
    await until(() => Boolean(phone.state.snapshot?.selected?.messages.some((message) => message.text === "Echo: AGENT_RC_CONNECTED")));

    phone.stop();
    bridge.stop();
    const restored = decodeProfile(saved);
    assert.ok(restored);
    assert.equal(restored.phonePublicKey, own.publicKey);
    bridge = new HostBridge(restored, controller, persist, log);
    bridge.start();
    phone.start();
    await until(() => phone.state.status === "online");
    phone.command({ action: "sync", sessionId });
    await until(() => phone.state.snapshot?.selected?.id === sessionId);
    acks.delete(sent);
    phone.retry(sent);
    await until(() => acks.has(sent));
    assert.equal(acks.get(sent)?.status, "applied", acks.get(sent)?.message);
    assert.equal(sends, 1, "Reconnect must not repeat work");

    const second = phone.command({ action: "send", sessionId, text: "AGENT_RC_RECONNECTED" });
    await until(() => acks.has(second));
    assert.equal(acks.get(second)?.status, "applied", acks.get(second)?.message);
    await until(() => Boolean(phone.state.snapshot?.selected?.messages.some((message) => message.text === "Echo: AGENT_RC_RECONNECTED")));
    assert.equal(launches, 1);
    assert.equal(sends, 2);
    phone.command({ action: "revoke" });
    await until(() => phone.state.status === "revoked");
    return {
      relay, launches, sends,
      verified: ["HTTP health", "WebSocket upgrade", "encrypted pairing", "two synthetic replies",
        "saved identity transport reconnect", "command deduplication", "revocation"],
    };
  } finally {
    phone.stop();
    bridge.stop();
    controller.stop();
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    relay: { type: "string" },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log("npm run smoke:relay -- --relay wss://YOUR-SERVICE.onrender.com\nChecks the real encrypted relay path with synthetic output, allowing up to three minutes for cold start and reconnect. No model calls or Keychain writes.");
    return;
  }
  const relay = relayUrlSchema.parse(values.relay);
  const stopped = new AbortController();
  const cancel = () => stopped.abort(new Error("Relay check cancelled"));
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(180_000)]);
    console.log(JSON.stringify(await smokeRelay(relay, signal), null, 2));
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
