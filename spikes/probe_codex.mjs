// Local experiment only: Node 20 needs --experimental-websocket.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

async function waitFor(read, description) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await delay(20);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function connect(url) {
  const socket = new WebSocket(url);
  const messages = [];
  let nextId = 0;
  let failure;
  socket.addEventListener("message", ({ data }) => {
    try {
      const message = JSON.parse(data);
      if (message.method && message.id !== undefined) {
        socket.send(JSON.stringify({
          id: message.id, error: { code: -32601, message: "Probe does not grant tool access" },
        }));
      }
      messages.push(message);
    } catch (error) {
      failure = error;
    }
  });
  socket.addEventListener("error", () => { failure = new Error("WebSocket failed"); });
  await waitFor(() => {
    if (failure) throw failure;
    return socket.readyState === WebSocket.OPEN ? true : undefined;
  }, "WebSocket connection");
  async function call(method, params) {
    const id = ++nextId;
    socket.send(JSON.stringify({ id, method, params }));
    const response = await waitFor(() => {
      if (failure) throw failure;
      if (socket.readyState !== WebSocket.OPEN) throw new Error("WebSocket closed");
      return messages.find((message) => message.id === id && !message.method);
    }, method);
    if (response.error) {
      throw new Error(`${method}: RPC error ${response.error.code}: ${response.error.message}`);
    }
    return response.result;
  }
  await call("initialize", {
    clientInfo: { name: "agent_rc_spike", version: "0.1.0" },
    capabilities: { experimentalApi: true },
  });
  socket.send(JSON.stringify({ method: "initialized" }));
  return { socket, call, messages };
}

assert.ok(process.argv.slice(2).every((argument) =>
  ["--ephemeral", "--live"].includes(argument)), "Unknown argument");
const ephemeral = process.argv.includes("--ephemeral");
const live = process.argv.includes("--live");
const version = execFileSync("codex", ["--version"], { encoding: "utf8" }).trim();
const cwd = await mkdtemp(join(tmpdir(), "agent-rc-codex-"));
const state = join(cwd, "state");
await mkdir(state);
let url;
let startupError;
const child = spawn("codex", ["app-server", "--listen", "ws://127.0.0.1:0"], {
  cwd, detached: true, stdio: ["ignore", "ignore", "pipe"],
  env: live ? process.env : { ...process.env, CODEX_HOME: state },
});
child.on("error", (error) => { startupError = error; });
const exited = once(child, "exit");
exited.catch((error) => { startupError = error; });
createInterface({ input: child.stderr }).on("line", (line) => {
  const listener = line.match(/^\s*listening on: (ws:\/\/127\.0\.0\.1:\d+)$/);
  if (listener) url = listener[1];
  console.error(line.split("; body:")[0]);
});
const clients = [];
const report = { harness: "codex", version, mode: "shared app-server WebSocket", ephemeral, live, verified: [] };
try {
  await waitFor(() => {
    if (startupError) throw startupError;
    if (child.exitCode !== null) throw new Error("App-server exited before becoming ready");
    return url;
  }, "startup");
  const ready = await fetch(`${url.replace("ws:", "http:")}/readyz`, { signal: AbortSignal.timeout(3000) });
  assert.equal(ready.status, 200);
  const local = await connect(url);
  clients.push(local);
  const created = await local.call("thread/start", {
    cwd, ephemeral, sandbox: "read-only", approvalPolicy: "on-request",
    baseInstructions: "This is a synthetic protocol probe. Never use tools. Reply only with the requested word.",
  });
  const id = created.thread.id;
  assert.ok(id);
  report.verified.push("fresh thread created in an isolated app-server");
  if (live) {
    const started = await local.call("turn/start", {
      threadId: id, input: [{ type: "text", text: "Reply with exactly ONE.", text_elements: [] }],
    });
    const completed = await waitFor(() => local.messages.find((message) =>
      message.method === "turn/completed" && message.params.turn.id === started.turn.id
    ), "first model turn");
    report.model_turn_status = completed.params.turn.status;
    if (report.model_turn_status !== "completed") throw new Error("Model turn did not complete successfully");
    report.verified.push("first model turn completed before rejoin");
  }
  const remote = await connect(url);
  clients.push(remote);
  assert.ok((await remote.call("thread/loaded/list", {})).data.includes(id));
  assert.equal((await remote.call("thread/resume", { threadId: id })).thread.id, id);
  report.verified.push("second client enumerated a loaded thread and resumed its ID");
  await remote.call("thread/name/set", { threadId: id, name: "agent-rc-live-probe" });
  await waitFor(() => local.messages.find((message) =>
    message.method === "thread/name/updated" && message.params.threadId === id
  ), "cross-client live event");
  report.verified.push("second client's change streamed to the first client");
  remote.socket.close();
  await waitFor(() => remote.socket.readyState === WebSocket.CLOSED ? true : undefined, "client close");
  const rejoined = await connect(url);
  clients.push(rejoined);
  assert.ok((await rejoined.call("thread/loaded/list", {})).data.includes(id));
  assert.equal((await rejoined.call("thread/resume", { threadId: id })).thread.id, id);
  assert.equal(child.exitCode, null);
  report.verified.push("new client connection rejoined while original server and first client remained alive");
  report.not_tested = ["follow-up model turns", "permissions", "interruption", "ordinary TUI coexistence", "server restart"];
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(JSON.stringify({ ...report, blocker: error.message }, null, 2));
  process.exitCode = 1;
} finally {
  for (const client of clients) client.socket.close();
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    process.kill(-child.pid, "SIGTERM");
    await Promise.race([exited, delay(5000)]);
    if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid, "SIGKILL");
    await exited;
  }
  await rm(cwd, { recursive: true });
}
