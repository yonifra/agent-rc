import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { runWireless, tunnelUrl } from "../../../scripts/wireless";
import { createRelay } from "../../relay/src/server";

async function until(check: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 15_000;
  while (!await check()) {
    if (Date.now() > deadline) throw new Error("Wireless fixture timed out");
    await delay(20);
  }
}
async function fixture(mode = "ready") {
  const directory = await mkdtemp(join(tmpdir(), "agent-rc-wireless-test-"));
  const record = join(directory, "tunnel.json");
  const harnessPid = join(directory, "harness.pid");
  await writeFile(join(directory, "cloudflared"), `#!/usr/bin/env node
const fs = require("node:fs");
fs.writeFileSync(process.env.TEST_TUNNEL_RECORD, JSON.stringify({pid:process.pid,args:process.argv.slice(2)}));
if (process.env.TEST_TUNNEL_MODE === "exit") {
  console.error("Synthetic tunnel failure");
  process.exitCode = 9;
} else {
  if (process.env.TEST_TUNNEL_MODE === "stubborn") process.on("SIGTERM", () => {});
  if (process.env.TEST_TUNNEL_MODE !== "no-url") {
    process.stderr.write("https://wireless-");
    setImmediate(() => process.stderr.write("fixture.trycloudflare.com\\n"));
  }
  setInterval(() => {}, 1000);
}
`, { mode: 0o755 });
  const acp = await readFile(new URL("./fixtures/acp.cjs", import.meta.url), "utf8");
  await writeFile(join(directory, "copilot"), acp.replace("#!/usr/bin/env node", `#!/usr/bin/env node
if (process.env.TEST_TUNNEL_MODE === "host-exit" && process.argv.includes("--version")) process.kill(process.ppid, "SIGTERM");
if (!process.argv.includes("--version")) require("node:fs").writeFileSync(process.env.TEST_HARNESS_PID, String(process.pid));`),
  { mode: 0o755 });
  let text = "";
  const output = new Writable({ write(chunk, _encoding, done) { text += chunk.toString(); done(); } });
  const env = {
    ...process.env, PATH: `${directory}:${dirname(process.execPath)}:${process.env.PATH}`,
    TEST_TUNNEL_RECORD: record, TEST_HARNESS_PID: harnessPid, TEST_TUNNEL_MODE: mode,
  };
  return { directory, record, harnessPid, output, env, text: () => text };
}
function localUrl(text: string) {
  const url = text.match(/Local relay: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
  assert.ok(url);
  return url;
}
async function assertStopped(value: Awaited<ReturnType<typeof fixture>>) {
  const record = JSON.parse(await readFile(value.record, "utf8")) as { pid: number };
  assert.throws(() => process.kill(record.pid, 0), { code: "ESRCH" });
  await assert.rejects(fetch(`${localUrl(value.text())}/healthz`, { signal: AbortSignal.timeout(1000) }));
}

// AC: Only a valid generated HTTPS tunnel hostname may reach the companion.
// Behavior: Parse CLI output -> reject lookalike hosts, cleartext URLs, ports and injected commands.
// @category: core-functionality
// @dependency: none
// @complexity: low
// ROI: 8
test("wireless launcher accepts only generated Quick Tunnel URLs", async () => {
  assert.equal(tunnelUrl("| https://valid-relay.trycloudflare.com |"), "https://valid-relay.trycloudflare.com");
  assert.equal(tunnelUrl('{"message":"https://valid-relay.trycloudflare.com\\n"}'), "https://valid-relay.trycloudflare.com");
  for (const value of ["http://valid.trycloudflare.com", "https://valid.trycloudflare.com.evil.test",
    "https://valid.trycloudflare.com:9443", "https://valid.trycloudflare.com;touch /tmp/file"]) {
    assert.equal(tunnelUrl(value), undefined);
  }
  await assert.rejects(runWireless({ sessions: ["copilot=relative"], name: "Test", signal: new AbortController().signal }),
    /absolute\/project/);
});

// AC: One command waits for the public endpoint, then creates a fresh companion without touching existing services.
// Behavior: Stub only external cloudflared/provider boundaries -> real relay, companion and ACP startup -> owned cleanup.
// @category: integration
// @dependency: relay, companion, subprocesses, external network contract
// @complexity: medium
// ROI: 9
test("wireless launcher starts the real companion after readiness and cleans up on cancellation", async () => {
  const value = await fixture();
  const controller = new AbortController();
  const foreign = createRelay();
  foreign.server.listen(0, "127.0.0.1");
  await once(foreign.server, "listening");
  const address = foreign.server.address();
  assert.ok(address && typeof address !== "string");
  let probes = 0;
  let failure: unknown;
  const running = runWireless({
    sessions: [`copilot=${value.directory}`], name: "Synthetic wireless host",
    signal: controller.signal, env: value.env, output: value.output,
    verify: async (url) => {
      assert.equal(url, "https://wireless-fixture.trycloudflare.com");
      assert.ok(!value.text().includes("Pairing code"));
      probes++;
      if (probes === 1) throw new Error("Synthetic DNS propagation delay");
      const response = await fetch(`${localUrl(value.text())}/healthz`);
      assert.deepEqual(await response.json(), { status: "ok" });
    },
  }).catch((error: unknown) => { failure = error; });
  try {
    await until(() => {
      if (failure) throw failure;
      return /\[copilot [^\]]+\] idle:/.test(value.text());
    });
    const pairing = value.text().match(/Pairing code \(manual alternative\): (\{[^\n]+\})/);
    assert.ok(pairing);
    assert.equal(JSON.parse(pairing[1]!).relay, "wss://wireless-fixture.trycloudflare.com");
    assert.equal(JSON.parse(pairing[1]!).hostName, "Synthetic wireless host");
    assert.equal(probes, 2);
    const record = JSON.parse(await readFile(value.record, "utf8")) as { args: string[] };
    assert.equal(record.args[record.args.indexOf("--url") + 1], localUrl(value.text()));
    controller.abort();
    await running;
    assert.equal(failure, undefined);
    await assertStopped(value);
    const pid = Number(await readFile(value.harnessPid, "utf8"));
    await until(() => {
      try { process.kill(pid, 0); return false; }
      catch (error) { if (error instanceof Error && "code" in error && error.code === "ESRCH") return true; throw error; }
    });
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/healthz`)).status, 200);
  } finally {
    controller.abort();
    await running;
    await foreign.close();
    await rm(value.directory, { recursive: true });
  }
});

// AC: Failed startup never leaves a stale QR, relay or tunnel running.
// Behavior: Fail each startup phase -> report the cause and stop all owned services.
// @category: integration
// @dependency: relay, companion, subprocesses, external network contract
// @complexity: medium
// ROI: 9
test("wireless launcher stops on tunnel failure, readiness timeout and companion exit", async () => {
  for (const mode of ["exit", "no-url", "unreachable", "host-exit", "stubborn", "missing"]) {
    const value = await fixture(mode);
    try {
      if (mode === "missing") {
        await rm(join(value.directory, "cloudflared"));
        value.env.PATH = value.directory;
      }
      const running = runWireless({
        sessions: [`copilot=${value.directory}`], name: "Failure fixture",
        signal: new AbortController().signal, env: value.env, output: value.output,
        check: mode === "stubborn",
        startupTimeoutMs: mode === "no-url" || mode === "unreachable" ? 1000 : 15_000,
        verify: async () => { if (mode === "unreachable") throw new Error("Synthetic WSS failure"); },
      });
      if (mode === "stubborn") await running;
      else await assert.rejects(running, mode === "exit" ? /Tunnel exited unexpectedly \(9\)/ :
        mode === "host-exit" ? /Companion exited unexpectedly/ :
          mode === "missing" ? /Install cloudflared/ : /Wireless startup timed out/);
      if (mode !== "host-exit") assert.ok(!value.text().includes("Pairing code"));
      if (mode === "missing") {
        await assert.rejects(fetch(`${localUrl(value.text())}/healthz`, { signal: AbortSignal.timeout(1000) }));
      } else await assertStopped(value);
    } finally { await rm(value.directory, { recursive: true }); }
  }
});
