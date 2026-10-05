import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { stat } from "node:fs/promises";
import { hostname } from "node:os";
import { isAbsolute } from "node:path";
import { createInterface } from "node:readline";
import { type Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { WebSocket } from "ws";
import { z } from "zod";
import { harnessSchema } from "@agent-rc/core";
import { createRelay } from "../packages/relay/src/server";
import { expoPush } from "../packages/relay/src/push";

const stopped = Symbol("stopped");
const root = fileURLToPath(new URL("../", import.meta.url));
const companion = fileURLToPath(new URL("../packages/host/src/cli.ts", import.meta.url));

export function tunnelUrl(line: string): string | undefined {
  return line.match(/https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com(?=[\s"|\\]|$)/)?.[0];
}

export async function verifyRelay(url: string, signal: AbortSignal): Promise<void> {
  const attempt = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const response = await fetch(new URL("/healthz", url), { signal: attempt, redirect: "error" });
  if (!response.ok) throw new Error(`Relay health check returned HTTP ${response.status}`);
  z.object({ status: z.literal("ok") }).parse(await response.json());
  const address = new URL("/relay", url);
  address.protocol = address.protocol === "https:" ? "wss:" : "ws:";
  await new Promise<void>((resolve, reject) => {
    attempt.throwIfAborted();
    const socket = new WebSocket(address, { handshakeTimeout: 8000 });
    let opened = false;
    const abort = () => { reject(attempt.reason); socket.terminate(); };
    attempt.addEventListener("abort", abort, { once: true });
    socket.once("open", () => { opened = true; socket.close(1000, "Readiness check complete"); });
    socket.once("error", reject);
    socket.once("close", () => {
      attempt.removeEventListener("abort", abort);
      if (opened) resolve();
      else reject(new Error("Public WebSocket closed before the upgrade completed"));
    });
  });
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (!child.pid) return;
  const signal = (value: NodeJS.Signals) => {
    try { process.kill(-child.pid!, value); }
    catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
    }
  };
  const exited = child.exitCode !== null || child.signalCode !== null;
  const finished = exited ? Promise.resolve() : once(child, "exit").then(() => {});
  async function wait(milliseconds: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        finished.then(() => true),
        new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), milliseconds); }),
      ]);
    } finally { clearTimeout(timer); }
  }
  // Each child has its own process group; never signal a name or a pre-existing service.
  signal("SIGTERM");
  if (!exited) await wait(7000);
  signal("SIGKILL");
  if (!await wait(2000)) throw new Error(`Owned process ${child.pid} did not exit after SIGKILL`);
}

type WirelessOptions = {
  sessions: string[];
  name: string;
  check?: boolean;
  signal: AbortSignal;
  env?: NodeJS.ProcessEnv;
  output?: Writable;
  verify?: typeof verifyRelay;
  startupTimeoutMs?: number;
};

export async function runWireless(options: WirelessOptions): Promise<void> {
  z.string().min(1).max(200).parse(options.name);
  if (!options.check) {
    if (!options.sessions.length || options.sessions.length > 32) throw new Error("Specify 1-32 sessions");
    for (const session of options.sessions) {
      const equal = session.indexOf("=");
      if (equal < 1 || !isAbsolute(session.slice(equal + 1))) throw new Error("--session must be harness=/absolute/project");
      harnessSchema.parse(session.slice(0, equal));
      if (!(await stat(session.slice(equal + 1))).isDirectory()) throw new Error("Session working directory is not a directory");
    }
  }
  const output = options.output ?? process.stdout;
  const log = (message: string) => { output.write(`${message}\n`); };
  const life = new AbortController();
  const cancel = () => life.abort(stopped);
  options.signal.addEventListener("abort", cancel, { once: true });
  if (options.signal.aborted) cancel();
  const relay = createRelay({ push: expoPush(options.env) });
  relay.server.on("error", (error) => life.abort(error));
  const children: ChildProcess[] = [];
  const errors: unknown[] = [];
  const diagnostics: string[] = [];
  let lastProbeError = "Tunnel URL has not been received";
  let stopping = false;
  const timeout = setTimeout(() => life.abort(new Error(`Wireless startup timed out: ${lastProbeError}`)),
    options.startupTimeoutMs ?? 120_000);

  function child(command: string, args: string[], label: string): ChildProcess {
    life.signal.throwIfAborted();
    const spawned = spawn(command, args, {
      cwd: root, env: options.env ?? process.env, detached: true,
      stdio: [label === "Companion" ? "inherit" : "ignore", "pipe", "pipe"],
    });
    children.push(spawned);
    spawned.once("error", (error) => life.abort(new Error(
      `${label} could not start: ${error.message}${label === "Tunnel" ? ". Install cloudflared with: brew install cloudflared" : ""}`)));
    spawned.once("exit", (code, signal) => {
      if (!stopping && !life.signal.aborted) {
        life.abort(new Error(`${label} exited unexpectedly (${code ?? signal}).${label === "Tunnel" ? `\n${diagnostics.join("\n")}` : ""}`));
      }
    });
    return spawned;
  }

  try {
    life.signal.throwIfAborted();
    const listening = once(relay.server, "listening");
    relay.server.listen(0, "127.0.0.1");
    await listening;
    const address = relay.server.address();
    if (!address || typeof address === "string") throw new Error("Local relay did not obtain a port");
    log(`Local relay: http://127.0.0.1:${address.port} (dedicated port; existing services are untouched)`);
    log("Opening a temporary public Cloudflare tunnel. Messages remain end-to-end encrypted.");
    const tunnel = child("cloudflared", [
      "tunnel", "--config", "/dev/null", "--no-autoupdate",
      "--url", `http://127.0.0.1:${address.port}`, "--metrics", "127.0.0.1:0",
    ], "Tunnel");
    const url = await new Promise<string>((resolve, reject) => {
      life.signal.throwIfAborted();
      life.signal.addEventListener("abort", () => reject(life.signal.reason), { once: true });
      for (const input of [tunnel.stdout!, tunnel.stderr!]) {
        createInterface({ input, signal: life.signal }).on("line", (line: string) => {
          const text = stripVTControlCharacters(line).slice(0, 4096);
          diagnostics.push(text);
          if (diagnostics.length > 8) diagnostics.shift();
          const url = tunnelUrl(text);
          if (url) resolve(url);
        });
      }
    });
    log("Waiting for public HTTPS and WSS connectivity...");
    const verify = options.verify ?? verifyRelay;
    while (true) {
      life.signal.throwIfAborted();
      try { await verify(url, life.signal); break; }
      catch (error) {
        if (life.signal.aborted) throw life.signal.reason;
        lastProbeError = error instanceof Error ? error.message : "Public relay check failed";
      }
      await delay(1000, undefined, { signal: life.signal });
    }
    clearTimeout(timeout);
    life.signal.throwIfAborted();
    const websocket = url.replace("https:", "wss:");
    log(`Wireless relay ready: ${websocket}`);
    if (!options.check) {
      log("Starting a NEW managed session. Scan the QR within five minutes; re-pair on each launch.");
      log("Temporary mode does not save trust or history. Ctrl+C stops this launcher and its own services.");
      const host = child(process.execPath, [
        "--import", "tsx", companion, "--ephemeral", "--relay", websocket, "--name", options.name,
        ...options.sessions.flatMap((session) => ["--session", session]),
      ], "Companion");
      host.stdout!.pipe(output, { end: false });
      host.stderr!.pipe(options.output ?? process.stderr, { end: false });
      await new Promise<void>((resolve) => {
        if (life.signal.aborted) resolve();
        else life.signal.addEventListener("abort", () => resolve(), { once: true });
      });
      life.signal.throwIfAborted();
    }
  } catch (error) {
    if (life.signal.reason !== stopped) errors.push(life.signal.aborted ? life.signal.reason : error);
  } finally {
    stopping = true;
    clearTimeout(timeout);
    life.abort(stopped);
    options.signal.removeEventListener("abort", cancel);
    log("Stopping wireless services...");
    for (const process of children.reverse()) {
      try { await stopChild(process); } catch (error) { errors.push(error); }
    }
    try { await relay.close(); } catch (error) { errors.push(error); }
  }
  if (errors.length) throw new AggregateError(errors, errors.map((error) => error instanceof Error ? error.message : String(error)).join("\n"));
}

async function main() {
  const { values } = parseArgs({ options: {
    session: { type: "string", multiple: true },
    name: { type: "string", default: `${hostname()} (wireless)` },
    check: { type: "boolean", default: false },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log(`Agent RC wireless quick start
  npm run wireless
  npm run wireless -- --session copilot=/absolute/project --name "My Mac"
  npm run wireless -- --check

Starts its own relay, public Quick Tunnel and temporary companion in one terminal.
Defaults to a NEW Copilot session in this repository. Repeat --session for more sessions.
Requires cloudflared (brew install cloudflared) and an authenticated harness CLI.
--check verifies public HTTPS/WSS and exits without starting a harness.
Each launch needs a fresh QR scan. Ctrl+C stops only this launcher's services.`);
    return;
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    await runWireless({
      sessions: values.session ?? [`copilot=${root.replace(/\/$/, "")}`],
      name: values.name!, check: values.check, signal: controller.signal,
    });
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Wireless startup failed");
    process.exitCode = 1;
  });
}
