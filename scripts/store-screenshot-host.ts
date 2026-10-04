import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { Controller } from "../packages/host/src/controller";
import { HostBridge } from "../packages/host/src/bridge";
import { newProfile } from "../packages/host/src/profile";
import { createRelay } from "../packages/relay/src/server";

// Only the harness boundary is synthetic; the native app, controller and encrypted channel are real.
const { values } = parseArgs({ options: { output: { type: "string" }, exercise: { type: "boolean" } } });
if (!values.output) throw new Error("Pass --output /private/path/pairing.json; the invitation expires in five minutes");
const output = resolve(values.output);
const advanceFile = `${output}.advance`;
const relay = createRelay();
relay.server.listen(0, "127.0.0.1");
await once(relay.server, "listening");
const address = relay.server.address();
assert.ok(address && typeof address === "object");
const profile = newProfile("Example Mac", `ws://127.0.0.1:${address.port}`);
const controller = new Controller(profile.pairing.hostName, async (name, _cwd, events, signal) => ({
  version: "synthetic-store-fixture",
  capabilities: {
    send: true, interrupt: false, permissions: true, questions: false,
    note: "Example session - synthetic content.",
  },
  async send(text) {
    if (name === "codex") {
      const answer = await events.request({
        kind: "permission", title: "Allow an edit to the example README?",
        choices: [
          { id: "allow", label: "Allow once", kind: "allow_once" },
          { id: "deny", label: "Deny", kind: "reject_once" },
        ],
        fields: [],
      });
      events.assistant(answer.choiceId === "allow"
        ? "Example approval received. No files were changed by this screenshot fixture."
        : "Example edit declined. No files were changed.", randomUUID());
    } else if (values.exercise && text === "history") {
      for (let index = 1; index <= 20; index++) events.assistant(
        `### History ${String(index).padStart(2, "0")}\nSynthetic example output for reviewing the scrolling behavior.\n\n\`const connected = true;\`\n\nThis is not a real repository change.`,
        randomUUID());
    } else if (values.exercise && text === "stream") {
      const key = randomUUID();
      for (let index = 1; index <= 80; index++) {
        await delay(125, undefined, { signal });
        events.assistant(`LIVE STEP ${String(index).padStart(2, "0")}: synthetic streaming output remains stable.\n\n`, key);
        // Burst boundaries let native accessibility inspection run without ending the active turn.
        if (index % 4 === 0) {
          while (true) {
            signal.throwIfAborted();
            const progress = await readFile(advanceFile, "utf8");
            if (!/^\d+$/.test(progress)) throw new Error("Invalid native exercise progress");
            if (Number(progress) >= index / 4) break;
            await delay(100, undefined, { signal });
          }
        }
      }
    } else {
      events.assistant("The example settings screen is ready for review. Reconnect now preserves the unsent draft, and the connection status is easier to find.", randomUUID());
    }
  },
  async interrupt() { throw new Error("This screenshot fixture does not implement interruption"); },
  stop() {},
}));
const bridge = new HostBridge(profile, controller, async () => {});
let wroteInvitation = false;
let wroteControl = false;
try {
  if (values.exercise) {
    await writeFile(advanceFile, "0", { mode: 0o600, flag: "wx" });
    wroteControl = true;
  }
  const sessionId = await controller.add("copilot", process.cwd(), "example-app");
  const ack = await controller.execute({
    id: randomUUID(), bootId: controller.bootId, expiresAt: Date.now() + 30_000,
    action: { action: "send", sessionId, text: values.exercise ? "history" : "Summarize the example changes before I review them." },
  });
  assert.equal(ack.status, "applied", ack.message);
  await controller.add("codex", process.cwd(), "example-app");
  await controller.add("copilot", process.cwd(), "example-tools");
  bridge.start();
  await writeFile(output, JSON.stringify({ port: address.port, pairing: profile.pairing }), { mode: 0o600, flag: "wx" });
  wroteInvitation = true;
  console.log(`Screenshot fixture ready; invitation saved to ${output}. No provider calls or real file edits.`);
  await new Promise<void>((done) => {
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
  });
} finally {
  bridge.stop();
  controller.stop();
  await relay.close();
  if (wroteInvitation) await unlink(output);
  if (wroteControl) await unlink(advanceFile);
}
