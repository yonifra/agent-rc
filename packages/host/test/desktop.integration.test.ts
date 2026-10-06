import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmod, copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { z } from "zod";
import { createRelay } from "../../relay/src/server";
import { DesktopInput } from "../src/desktop";

// AC: Native commands are bounded, typed and never interpreted as shell code.
// Behavior: Decode fragmented JSON and reject excess fields, oversized input and relative paths.
// @category: core-functionality
// @dependency: desktop command contract
// @complexity: low
// ROI: 9
test("desktop input validates bounded fragmented commands", () => {
  const received: unknown[] = [], failures: string[] = [];
  const input = new DesktopInput((command) => received.push(command), (error) => failures.push(error));
  const command = { type: "start", id: randomUUID(), harness: "copilot", cwd: "/a project/ユニコード" };
  const bytes = Buffer.from(`${JSON.stringify(command)}\n`);
  for (const byte of bytes) input.push(Buffer.from([byte]));
  assert.deepEqual(received, [command]);
  assert.deepEqual(failures, []);
  for (const value of [{ ...command, cwd: "relative" }, { ...command, shell: "bad" }, { type: "exec" }]) {
    const errors: string[] = [];
    new DesktopInput(() => assert.fail("Invalid request accepted"), (message) => errors.push(message))
      .push(Buffer.from(`${JSON.stringify(value)}\n`));
    assert.equal(errors.length, 1);
  }
  input.push(Buffer.alloc(8193, 65));
  assert.equal(failures.length, 1);
});

// AC: The GUI backend starts empty, dynamically launches only selected projects and shuts down on parent exit.
// Behavior: Spawn the real desktop CLI with a fixture harness -> observe typed readiness/start/stop/error events and EOF cleanup.
// @category: integration
// @dependency: companion, relay, child processes; fixture provider boundary
// @complexity: medium
// ROI: 9
test("desktop backend supports session lifecycle without a terminal", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-rc-desktop-"));
  const relay = createRelay();
  relay.server.listen(0, "127.0.0.1");
  await once(relay.server, "listening");
  const address = relay.server.address();
  assert.ok(address && typeof address !== "string");
  await copyFile(new URL("./fixtures/acp.cjs", import.meta.url), join(directory, "copilot"));
  await chmod(join(directory, "copilot"), 0o755);
  const bundle = process.env.AGENT_RC_COMPANION_BUNDLE;
  const executable = bundle ? join(resolve(bundle), "Contents/Resources/runtime/bin/node") : process.execPath;
  const entry = bundle ? [join(resolve(bundle), "Contents/Resources/backend/host.cjs")]
    : ["--import", "tsx", "packages/host/src/cli.ts"];
  const child = spawn(executable, [...entry,
    "--desktop", "--ephemeral", "--relay", `ws://127.0.0.1:${address.port}`], {
    cwd: bundle ? directory : process.cwd(),
    env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "",
      PATH: `${directory}:${dirname(executable)}:/usr/bin:/bin` },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const closed = once(child, "exit");
  const events: Record<string, unknown>[] = [];
  let error = "";
  child.stderr.on("data", (data) => { error += data; });
  createInterface({ input: child.stdout }).on("line", (line) => events.push(z.record(z.string(), z.unknown()).parse(JSON.parse(line))));
  const wait = async (predicate: () => boolean) => {
    const deadline = Date.now() + 15_000;
    while (!predicate()) {
      if (child.exitCode !== null || Date.now() > deadline) throw new Error(`Desktop check failed: ${error}`);
      await delay(20);
    }
  };
  const command = (value: Record<string, unknown>) => {
    const id = randomUUID();
    child.stdin.write(`${JSON.stringify({ ...value, id })}\n`);
    return id;
  };
  try {
    await wait(() => events.some((event) => event.type === "ready"));
    assert.equal(events.find((event) => event.type === "ready")?.version, 1);
    assert.ok(!JSON.stringify(events).includes("secretKey"));
    const invalid = command({ type: "start", harness: "copilot", cwd: join(directory, "missing") });
    await wait(() => events.some((event) => event.id === invalid));
    assert.ok(events.find((event) => event.id === invalid)?.error);
    const started = command({ type: "start", harness: "copilot", cwd: directory });
    await wait(() => events.some((event) => event.id === started));
    const id = z.string().uuid().parse(events.find((event) => event.id === started)?.sessionId);
    const stopped = command({ type: "stop", sessionId: id });
    await wait(() => events.some((event) => event.id === stopped));
    assert.equal(events.find((event) => event.id === stopped)?.error, undefined);
    const another = command({ type: "start", harness: "copilot", cwd: directory });
    await wait(() => events.some((event) => event.id === another));
    child.stdin.end();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const [code] = await Promise.race([closed, new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("Desktop EOF did not shut down")), 15_000);
    })]).finally(() => clearTimeout(timeout));
    assert.equal(code, 0, error);
  } finally {
    if (child.exitCode === null) { child.kill("SIGTERM"); await closed; }
    await relay.close();
    await rm(directory, { recursive: true });
  }
});
