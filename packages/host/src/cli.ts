#!/usr/bin/env node
import { parseArgs } from "node:util";
import { homedir, hostname } from "node:os";
import { basename, isAbsolute, resolve, join } from "node:path";
import { stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import qrcode from "qrcode-terminal";
import { z } from "zod";
import { type Action, type Session, harnessSchema, relayUrlSchema } from "@agent-rc/core";
import { Controller } from "./controller";
import { HostBridge } from "./bridge";
import { keychain, newProfile, type HostProfile } from "./profile";
import { historyStore } from "./storage";
import { DesktopInput, type DesktopCommand } from "./desktop";

const desktop = process.argv.includes("--desktop");
let outputClosed = false;
function emit(value: unknown): void {
  if (!outputClosed) process.stdout.write(`${JSON.stringify(value)}\n`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: {
    relay: { type: "string" }, name: { type: "string", default: hostname() },
    profile: { type: "string", default: "default" },
    session: { type: "string", multiple: true },
    ephemeral: { type: "boolean", default: false },
    desktop: { type: "boolean", default: false },
    "reset-pairing": { type: "boolean", default: false },
    "state-dir": { type: "string", default: join(homedir(), ".agent-rc") },
    help: { type: "boolean", short: "h" },
  }, strict: true });
  if (values.help) {
    console.log(`Agent RC companion
  npm run host -- --relay wss://relay.example --session copilot=/absolute/project
  Repeat --session for copilot, codex, claude, or gemini (maximum 32).
  --reset-pairing revokes the previous phone and creates a new five-minute invitation.
  --ephemeral is for disposable development only: no saved trust or history.
  Local controls: sessions | show <id> | send <id> <text> | interrupt <id> |
    respond <id> <request-id> <choice-id> | answer <id> <request-id> <JSON> | help`);
    return;
  }
  const name = z.string().min(1).max(200).parse(values.name);
  const profileName = z.string().regex(/^[\w-]{1,40}$/).parse(values.profile);
  const relay = relayUrlSchema.parse(values.relay);
  const sessions = (values.session ?? []).map((value) => {
    const equal = value.indexOf("=");
    if (equal < 1) throw new Error("--session must be harness=/absolute/project");
    if (!isAbsolute(value.slice(equal + 1))) throw new Error("Session paths must be explicit absolute directories");
    return { harness: harnessSchema.parse(value.slice(0, equal)), cwd: resolve(value.slice(equal + 1)) };
  });
  if ((!desktop && !sessions.length) || sessions.length > 32) throw new Error("Specify between 1 and 32 explicitly connected sessions");
  for (const session of sessions) if (!(await stat(session.cwd)).isDirectory()) throw new Error("Session working directory is not a directory");
  const credentials = values.ephemeral ? undefined : keychain(profileName);
  const state = values.ephemeral ? undefined : await historyStore(resolve(values["state-dir"]!), profileName);
  let profile: HostProfile;
  try {
    let loaded = await credentials?.load();
    if (loaded && values["reset-pairing"]) {
      // Tombstone first: a failed subsequent save must never resurrect the old phone.
      await credentials!.save({ ...loaded, revoked: true });
      loaded = undefined;
    }
    if (loaded?.revoked) throw new Error("This pairing is revoked; use --reset-pairing to enroll again");
    if (loaded && loaded.pairing.relay !== relay) throw new Error("Relay changed; use --reset-pairing and pair the phone again");
    if (!loaded || (!loaded.phonePublicKey && loaded.pairing.expiresAt <= Date.now())) {
      loaded = newProfile(name, relay);
      await credentials?.save(loaded);
    }
    profile = loaded;
  } catch (error) {
    await state?.unlock();
    throw error;
  }
  const controller = new Controller(name);
  let bridge: HostBridge | undefined;
  let terminal: ReturnType<typeof createInterface> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve();
  let storageFailed = false;
  let stopping = false;
  let history: Session[] | undefined;
  try { history = await state?.load(); }
  catch (error) { await state?.unlock(); throw error; }
  if (history) controller.restore(history);
  let snapshotTimer: ReturnType<typeof setTimeout> | undefined;
  function publishSessions() {
    snapshotTimer = undefined;
    emit({ type: "state", sessions: [...controller.sessions.values()].map(({ session }) => ({
      id: session.id, name: session.name, harness: session.harness, status: session.status,
      detail: session.detail, requests: session.requests.length,
    })), notice: controller.notice });
  }
  function publishPairing() {
    emit({ type: "ready", version: 1, hostName: name, relay,
      paired: Boolean(profile.phonePublicKey), revoked: profile.revoked,
      pairing: !profile.phonePublicKey && !profile.revoked ? profile.pairing : null });
  }
  const save = () => {
    saveTimer = undefined;
    if (!state || storageFailed) return;
    saving = saving.then(() => state.save(controller.history())).catch((error: unknown) => {
      storageFailed = true;
      const message = error instanceof Error ? error.message : "Storage unavailable";
      console.error(message);
      controller.reportStorageError(message);
    });
  };
  const displayed = new Map<string, string>();
  const unsubscribe = controller.onChange(() => {
    if (!stopping && state && !storageFailed && !saveTimer) saveTimer = setTimeout(save, 1000);
    if (desktop) {
      if (!stopping && !snapshotTimer) snapshotTimer = setTimeout(publishSessions, 200);
      return;
    }
    for (const entry of controller.sessions.values()) {
      for (const request of entry.session.requests) {
        if (displayed.has(request.id)) continue;
        displayed.set(request.id, "request");
        console.log(`[${entry.session.id}] ${request.kind}: ${request.title}\nRequest ${request.id}: ${request.choices.map((choice) => `${choice.id}=${choice.label}`).join(", ")}`);
      }
      const status = entry.session.status;
      if (displayed.get(entry.session.id) !== status) {
        displayed.set(entry.session.id, status);
        console.log(`[${entry.session.harness} ${entry.session.id}] ${status}: ${entry.session.detail}`);
      }
    }
  });
  bridge = new HostBridge(profile, controller, async (updated: HostProfile) => {
    await credentials?.save(updated);
    profile = updated;
    if (desktop) publishPairing();
  }, desktop ? (message) => emit({ type: "diagnostic", message }) : console.error,
  desktop ? (status) => emit({ type: "connection", status }) : undefined);
  bridge.start();
  if (desktop) { publishPairing(); publishSessions(); }
  else if (!profile.phonePublicKey) {
    console.log("Scan in Agent RC on your phone. This one-use invitation expires in five minutes; do not share or publish it.");
    qrcode.generate(JSON.stringify(profile.pairing), { small: true });
    console.log(`Pairing code (manual alternative): ${JSON.stringify(profile.pairing)}`);
  } else console.log("Existing phone identity loaded from Keychain. Use --reset-pairing to revoke it and re-pair.");
  const startups = sessions.map((session) => controller.add(session.harness, session.cwd, basename(session.cwd) || session.harness));
  const pendingStarts = new Set<Promise<void>>();
  if (desktop) process.stdout.once("error", () => {
    outputClosed = true;
    console.error("Desktop parent disconnected; stopping managed sessions");
    void stop().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
  });
  const local = async (line: string) => {
    const match = line.trim().match(/^(\S+)(?:\s+(\S+))?(?:\s+([\s\S]+))?$/);
    if (!match) return;
    const [, verb, id, rest] = match;
    if (verb === "sessions" || verb === "help") {
      console.log(controller.snapshot().sessions.map((session) => `${session.id} ${session.harness} ${session.name}: ${session.status}`).join("\n"));
      console.log("show <id> | send <id> <text> | interrupt <id> | respond <id> <request-id> <choice-id> | answer <id> <request-id> <JSON>");
      return;
    }
    if (verb === "show") {
      const session = controller.snapshot(id).selected;
      if (!session) throw new Error("Unknown session");
      console.log(session.messages.map((message) => `${message.role}: ${message.text}`).join("\n\n"));
      return;
    }
    let action: Action;
    if (verb === "send") action = { action: "send", sessionId: id!, text: rest ?? "" };
    else if (verb === "interrupt") {
      const turnId = controller.snapshot(id).selected?.activeTurnId;
      if (!turnId) throw new Error("No active turn to interrupt");
      action = { action: "interrupt", sessionId: id!, turnId };
    }
    else if (verb === "respond" || verb === "answer") {
      const split = rest?.indexOf(" ") ?? -1;
      if (split < 0) throw new Error("Provide a request ID and response");
      const requestId = rest!.slice(0, split);
      action = verb === "respond" ? { action: "respond", sessionId: id!, requestId, choiceId: rest!.slice(split + 1) }
        : { action: "respond", sessionId: id!, requestId, answers: z.record(z.string(), z.union([z.string(), z.boolean()])).parse(JSON.parse(rest!.slice(split + 1))) };
    } else throw new Error("Unknown local command; type help");
    const ack = await controller.execute({ id: randomUUID(), bootId: controller.bootId, expiresAt: Date.now() + 30_000, action });
    console.log(`${ack.status}: ${ack.message}`);
    if (action.action === "send") {
      const message = controller.snapshot(action.sessionId).selected?.messages.findLast((message) => message.role === "assistant");
      if (message) console.log(message.text);
    }
  };
  if (desktop) {
    let busy = false;
    const handle = async (command: DesktopCommand) => {
      if (command.type === "shutdown") { await stop(); return; }
      if (stopping) throw new Error("Companion is shutting down");
      if (command.type === "stop") { controller.stopSession(command.sessionId); return; }
      if (busy) throw new Error("Another session is starting; wait for it to finish");
      busy = true;
      try {
        if (!(await stat(command.cwd)).isDirectory()) throw new Error("Choose an existing project directory");
        if (stopping) throw new Error("Companion is shutting down");
        const id = await controller.add(command.harness, command.cwd, basename(command.cwd) || command.harness);
        const session = controller.snapshot(id).selected!;
        if (session.status === "error") throw new Error(session.detail);
        return id;
      } finally { busy = false; }
    };
    const input = new DesktopInput((command) => {
      const pending = handle(command).then((sessionId) => {
        emit({ type: "result", id: command.id, sessionId });
      }).catch((error: unknown) => {
        emit({ type: "result", id: command.id, error: error instanceof Error ? error.message : "Desktop command failed" });
      });
      if (command.type === "start") {
        pendingStarts.add(pending);
        void pending.finally(() => pendingStarts.delete(pending));
      }
    }, (message) => {
      emit({ type: "error", message });
      void stop().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
    });
    process.stdin.on("data", (chunk: Buffer) => input.push(chunk));
    process.stdin.once("end", () => { void stop().catch((error: unknown) => { console.error(error); process.exitCode = 1; }); });
  } else if (process.stdin.isTTY) {
    terminal = createInterface({ input: process.stdin });
    terminal.on("line", (line) => { local(line).catch((error: Error) => console.error(error.message)); });
  }
  async function stop() {
    if (stopping) return;
    stopping = true;
    clearTimeout(saveTimer);
    clearTimeout(snapshotTimer);
    unsubscribe();
    bridge?.stop();
    terminal?.close();
    if (desktop) { process.stdin.removeAllListeners("data"); process.stdin.pause(); }
    controller.stop();
    await Promise.all(startups);
    await Promise.all(pendingStarts);
    await saving;
    try { if (state && !storageFailed) await state.save(controller.history()); }
    finally { await state?.unlock(); }
  }
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => { stop().catch((error: Error) => { console.error(error.message); process.exitCode = 1; }); });
  }
  await Promise.all(startups);
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Companion startup failed");
  process.exitCode = 1;
});
