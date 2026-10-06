import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { type Capabilities, type HarnessName, type PendingRequest, type Usage } from "@agent-rc/core";
import { LineRpc } from "./rpc";

export type Answer = { choiceId?: string; answers?: Record<string, string | boolean> };
export type HarnessEvents = {
  assistant(text: string, key: string): void;
  activity(text: string): void;
  usage(value: Usage): void;
  request(value: Omit<PendingRequest, "id" | "expiresAt">): Promise<Answer>;
  ended(reason: string): void;
};
export type Adapter = {
  version: string; capabilities: Capabilities;
  send(text: string): Promise<void>;
  interrupt(): Promise<void>;
  stop(): void;
};
const object = z.record(z.string(), z.unknown());
const requestId = z.union([z.string(), z.number()]);
const turnResult = z.object({ turn: z.object({ id: z.string(), status: z.string() }) });
const strings = z.array(z.string()).max(30);
const tools = {
  copilot: ["--acp", "--no-remote", "--no-remote-export"],
  gemini: ["--acp"],
  codex: ["app-server", "--stdio"],
  claude: ["--print", "--input-format", "stream-json", "--output-format", "stream-json",
    "--verbose", "--include-partial-messages", "--permission-prompt-tool", "stdio"],
} satisfies Record<HarnessName, string[]>;
const supported = { copilot: [1, 0, 91], codex: [0, 154, 0], claude: [2, 1, 208], gemini: [0, 46, 0] } as const;

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
async function bounded<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), milliseconds);
    })]);
  } finally { clearTimeout(timer!); }
}

export async function startHarness(name: HarnessName, cwd: string, events: HarnessEvents, signal?: AbortSignal): Promise<Adapter> {
  const version = z.string().min(1).max(200).parse((await promisify(execFile)(name, ["--version"], { timeout: 15_000, maxBuffer: 16_384 })).stdout.trim().split("\n")[0]);
  const match = version.match(/(\d+)\.(\d+)\.(\d+)/);
  const [major, minor, patch] = supported[name];
  if (!match || Number(match[1]) !== major || Number(match[2]) !== minor || Number(match[3]) < patch!) {
    throw new Error(`Unsupported ${name} version. Expected ${major}.${minor}.${patch} or a later patch in that series; rerun the runtime probe before upgrading.`);
  }
  const acp = name === "copilot" || name === "gemini";
  const capabilities: Capabilities = {
    send: true, interrupt: true, permissions: true, questions: acp || name === "codex",
    note: acp ? "Managed ACP session. Follow-ups when idle; interrupt active work. Questions support text, choices and booleans; authentication URL flows stay on the host."
      : name === "codex" ? "Managed app-server session; this upstream interface is experimental."
        : "Managed Claude streaming session. Questions in the conversation can be answered with a follow-up.",
  };
  let sessionId = "";
  let streamKey = "";
  let streamed = false;
  let active: ReturnType<typeof deferred> | undefined;
  let acpTurn: Promise<void> | undefined;
  let codexTurnId: Promise<string> | undefined;
  let stopping = false;
  let claudeInput = 0;
  let claudeOutput = 0;
  let claudeCost = 0;
  const earlyMessages: Record<string, unknown>[] = [];
  const rpc = new LineRpc(name, tools[name], cwd, (message) => {
    handle(message).catch((error: unknown) => {
      const failure = error instanceof Error ? error : new Error("Invalid harness interaction");
      const reason = failure.message.slice(0, 500);
      events.activity(`Unsupported or failed harness interaction: ${reason}`);
      if (!rpc.connected) return;
      if (message.id !== undefined && message.method) {
        rpc.send({ jsonrpc: "2.0", id: requestId.parse(message.id), error: { code: -32603, message: reason } });
      } else if (message.type === "control_request" && typeof message.request_id === "string") {
        rpc.send({ type: "control_response", response: { subtype: "error", request_id: message.request_id, error: reason } });
      } else {
        active?.reject(failure);
      }
    });
  }, (reason) => {
    active?.reject(new Error(reason));
    events.ended(reason);
  }, (line) => {
    // Diagnostics stay at the endpoints; never forward them to the relay in plaintext.
    if (/error|failed|unsupported/i.test(line)) events.activity(line.slice(0, 500));
  }, name !== "codex");
  signal?.addEventListener("abort", () => rpc.stop(), { once: true });
  if (signal?.aborted) { rpc.stop(); throw new Error("Session startup cancelled"); }

  async function handle(message: Record<string, unknown>): Promise<void> {
    if (acp) {
      if (message.method === "session/update" && !sessionId) {
        if (earlyMessages.length >= 64) throw new Error("Too many pre-initialization events");
        earlyMessages.push(message);
        return;
      }
      if (message.method === "session/update") {
        const { params } = z.object({ params: z.object({
          sessionId: z.string(),
          update: z.object({ sessionUpdate: z.string() }).passthrough(),
        }) }).parse(message);
        if (params.sessionId !== sessionId) throw new Error("Update refers to another session");
        const update = params.update;
        if (update.sessionUpdate === "agent_message_chunk") {
          const content = z.object({ type: z.string(), text: z.string().optional() }).parse(update.content);
          if (content.type === "text" && content.text) events.assistant(content.text, streamKey);
        } else if (update.sessionUpdate === "usage_update") {
          const usage = z.object({
            used: z.number().int().nonnegative(),
            size: z.number().int().positive(),
            cost: z.object({
              amount: z.number().nonnegative(),
              currency: z.string().regex(/^[A-Z]{3}$/),
            }).optional(),
          }).parse(update);
          events.usage({ totalTokens: usage.used, contextWindow: usage.size, ...(usage.cost ? { cost: usage.cost } : {}) });
        } else if (["tool_call", "tool_call_update"].includes(update.sessionUpdate)) {
          const activity = z.object({ title: z.string().optional(), status: z.string().optional() }).parse(update);
          events.activity([activity.title, activity.status].filter(Boolean).join(": ") || "Tool activity");
        }
      } else if (message.method === "elicitation/create") {
        const property = z.strictObject({
          type: z.enum(["string", "boolean"]), title: z.string().optional(), description: z.string().optional(),
          enum: z.array(z.string().max(200)).max(30).optional(), default: z.union([z.string(), z.boolean()]).optional(),
        });
        const params = z.object({
          sessionId: z.string(), mode: z.literal("form"), message: z.string(),
          requestedSchema: z.strictObject({
            type: z.literal("object"), properties: z.record(z.string(), property),
            required: z.array(z.string()).max(10).optional(),
            additionalProperties: z.literal(false).optional(),
          }),
        }).parse(message.params);
        if (params.sessionId !== sessionId) throw new Error("Question refers to another session");
        const fields = Object.entries(params.requestedSchema.properties);
        if (!fields.length || fields.length > 10) throw new Error("Question form must have between 1 and 10 fields");
        const answer = await events.request({
          kind: "question", title: params.message,
          choices: [{ id: "decline", label: "Decline", kind: "decline" }, { id: "cancel", label: "Cancel", kind: "cancel" }],
          fields: fields.map(([name, field]) => ({
            name, label: field.title ?? field.description ?? name,
            required: params.requestedSchema.required?.includes(name) ?? false,
            kind: field.type === "boolean" ? "boolean" : field.enum?.length ? "choice" : "text",
            options: field.enum ?? [],
          })),
        });
        rpc.send({ jsonrpc: "2.0", id: requestId.parse(message.id), result: answer.choiceId
          ? { action: answer.choiceId } : { action: "accept", content: answer.answers ?? {} } });
      } else if (message.method === "session/request_permission") {
        const params = z.object({
          sessionId: z.string(),
          toolCall: z.object({ title: z.string().optional() }).passthrough(),
          options: z.array(z.object({
            optionId: z.string(), name: z.string(),
            kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]),
          })).min(1).max(20),
        }).parse(message.params);
        if (params.sessionId !== sessionId) throw new Error("Permission refers to another session");
        const answer = await events.request({
          kind: "permission", title: params.toolCall.title ?? "Harness permission request", fields: [],
          choices: params.options.map((value) => ({ id: value.optionId, label: value.name, kind: value.kind })),
        });
        if (!params.options.some((value) => value.optionId === answer.choiceId)) throw new Error("Invalid permission choice");
        rpc.send({ jsonrpc: "2.0", id: requestId.parse(message.id),
          result: { outcome: { outcome: "selected", optionId: answer.choiceId } } });
      } else if (message.id !== undefined && message.method) {
        throw new Error(`ACP operation ${String(message.method)} is not supported by this companion`);
      }
      return;
    }
    if (name === "codex") {
      const params = message.params === undefined ? {} : object.parse(message.params);
      if (typeof params.threadId === "string" && params.threadId !== sessionId) throw new Error("Event refers to another thread");
      if (message.method === "item/agentMessage/delta") {
        const delta = z.object({ delta: z.string(), itemId: z.string() }).parse(params);
        events.assistant(delta.delta, delta.itemId);
      } else if (message.method === "thread/tokenUsage/updated") {
        const usage = z.object({
          tokenUsage: z.object({
            total: z.object({
              inputTokens: z.number().int().nonnegative(),
              outputTokens: z.number().int().nonnegative(),
              totalTokens: z.number().int().nonnegative(),
            }).passthrough(),
            modelContextWindow: z.number().int().positive().nullable().optional(),
          }),
        }).parse(params).tokenUsage;
        events.usage({
          inputTokens: usage.total.inputTokens,
          outputTokens: usage.total.outputTokens,
          totalTokens: usage.total.totalTokens,
          ...(usage.modelContextWindow ? { contextWindow: usage.modelContextWindow } : {}),
        });
      } else if (message.method === "turn/completed") {
        const result = turnResult.parse(params);
        const expected = codexTurnId;
        if (expected && result.turn.id === await expected) {
          if (["completed", "interrupted"].includes(result.turn.status)) active?.resolve();
          else active?.reject(new Error("Harness turn failed; partial work may exist. Check the local harness diagnostics."));
        }
      } else if (message.method === "item/started") {
        const item = z.object({ item: z.object({ type: z.string() }) }).parse(params).item;
        if (item.type !== "agentMessage") events.activity(item.type);
      } else if (["item/commandExecution/requestApproval", "item/fileChange/requestApproval"].includes(String(message.method))) {
        const details = z.object({ command: z.string().optional(), reason: z.string().nullable().optional() }).parse(params);
        const answer = await events.request({
          kind: "permission", title: details.command ?? details.reason ?? "Approve file changes?",
          fields: [], choices: [
            { id: "accept", label: "Allow once", kind: "allow_once" },
            { id: "decline", label: "Deny", kind: "reject_once" },
          ],
        });
        rpc.send({ id: requestId.parse(message.id), result: { decision: answer.choiceId } });
      } else if (message.method === "item/tool/requestUserInput") {
        const questions = z.object({ questions: z.array(z.object({
          id: z.string(), question: z.string(),
          options: z.array(z.object({ label: z.string() })).nullable().optional(),
        })).min(1).max(10) }).parse(params).questions;
        const answer = await events.request({
          kind: "question", title: "The harness needs your input", choices: [],
          fields: questions.map((question) => ({
            name: question.id, label: question.question, required: true,
            kind: question.options?.length ? "choice" : "text",
            options: question.options?.map((option) => option.label) ?? [],
          })),
        });
        rpc.send({ id: requestId.parse(message.id), result: {
          answers: Object.fromEntries(questions.map((question) => [
            question.id, { answers: [String(answer.answers?.[question.id] ?? "")] },
          ])),
        } });
      } else if (message.method === "error") {
        events.activity("Codex reported a provider error; the active turn may fail.");
      } else if (message.id !== undefined && message.method) {
        throw new Error(`Codex operation ${String(message.method)} is not supported`);
      }
      return;
    }
    if (message.type === "control_request") {
      const request = z.object({ subtype: z.string(), tool_name: z.string().optional(), input: object.optional() }).parse(message.request);
      if (request.subtype !== "can_use_tool" || !request.tool_name || !request.input) {
        throw new Error(`Claude control ${request.subtype} is not supported`);
      }
      const answer = await events.request({
        kind: "permission", title: `${request.tool_name}\n${JSON.stringify(request.input).slice(0, 12_000)}`, fields: [],
        choices: [{ id: "allow", label: "Allow once", kind: "allow_once" }, { id: "deny", label: "Deny", kind: "reject_once" }],
      });
      rpc.send({ type: "control_response", response: {
        subtype: "success", request_id: z.string().parse(message.request_id),
        response: answer.choiceId === "allow" ? { behavior: "allow", updatedInput: request.input }
          : { behavior: "deny", message: "Denied by the developer" },
      } });
    } else if (message.type === "stream_event") {
      const event = object.parse(message.event);
      if (event.type === "content_block_delta") {
        const delta = object.parse(event.delta);
        if (delta.type === "text_delta") {
          streamed = true;
          events.assistant(z.string().parse(delta.text), streamKey);
        }
      }
    } else if (message.type === "assistant") {
      const content = z.object({ content: z.array(object) }).parse(message.message).content;
      for (const part of content) {
        if (part.type === "text" && !streamed) events.assistant(z.string().parse(part.text), streamKey);
        if (part.type === "tool_use") events.activity(`Tool: ${z.string().parse(part.name)}`);
      }
    } else if (message.type === "result") {
      const result = z.object({
        is_error: z.boolean(), result: z.string().optional(), errors: strings.optional(),
        usage: z.object({
          input_tokens: z.number().int().nonnegative(),
          output_tokens: z.number().int().nonnegative(),
          cache_creation_input_tokens: z.number().int().nonnegative().optional(),
          cache_read_input_tokens: z.number().int().nonnegative().optional(),
        }).optional(),
        total_cost_usd: z.number().nonnegative().optional(),
      }).parse(message);
      if (result.usage) {
        claudeInput += result.usage.input_tokens + (result.usage.cache_creation_input_tokens ?? 0) +
          (result.usage.cache_read_input_tokens ?? 0);
        claudeOutput += result.usage.output_tokens;
        claudeCost += result.total_cost_usd ?? 0;
        events.usage({
          inputTokens: claudeInput, outputTokens: claudeOutput, totalTokens: claudeInput + claudeOutput,
          ...(claudeCost ? { cost: { amount: claudeCost, currency: "USD" } } : {}),
        });
      }
      if (result.is_error) active?.reject(new Error((result.errors?.join("; ") || result.result || "Claude turn failed").slice(0, 500)));
      else active?.resolve();
    } else if (message.type === "system" && message.subtype === "api_retry") {
      events.activity(`Provider retry ${typeof message.attempt === "number" ? message.attempt : ""}; waiting for the harness`);
    }
  }

  try {
    if (acp) {
      const init = z.object({ protocolVersion: z.literal(1) }).parse(await rpc.request("initialize", {
        protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } }, clientInfo: { name: "agent-rc", version: "0.1.0" },
      }));
      void init;
      const created = z.object({ sessionId: z.string() }).parse(await rpc.request("session/new", { cwd, mcpServers: [] }, 60_000));
      sessionId = created.sessionId;
      for (const message of earlyMessages) await handle(message);
    } else if (name === "codex") {
      await rpc.request("initialize", { clientInfo: { name: "agent_rc", version: "0.1.0" }, capabilities: { experimentalApi: true } });
      rpc.send({ method: "initialized" });
      const created = z.object({ thread: z.object({ id: z.string() }) }).parse(await rpc.request("thread/start", {
        cwd, approvalPolicy: "on-request", sandbox: "workspace-write",
      }, 60_000));
      sessionId = created.thread.id;
    } else {
      await rpc.control("initialize", { hooks: null });
    }
  } catch (error) {
    rpc.stop();
    throw error;
  }
  return {
    version, capabilities,
    async send(text) {
      if (stopping || active || acpTurn) throw new Error("Harness is busy or has ended");
      streamKey = randomUUID();
      streamed = false;
      if (acp) {
        acpTurn = (async () => {
          const result = z.object({ stopReason: z.string() }).parse(await rpc.request("session/prompt", {
            sessionId, prompt: [{ type: "text", text }],
          }, 3_600_000));
          if (!["end_turn", "cancelled"].includes(result.stopReason)) throw new Error(`Harness stopped: ${result.stopReason}`);
        })();
        try { await acpTurn; } finally { acpTurn = undefined; }
      } else {
        active = deferred();
        // Install the rejection handler before a fast child can emit completion/exit.
        const result = bounded(active.promise, 3_600_000, "Harness turn exceeded one hour; inspect the host before retrying");
        try {
          if (name === "codex") {
            codexTurnId = rpc.request("turn/start", { threadId: sessionId, input: [{ type: "text", text, text_elements: [] }] })
              .then((value) => z.object({ turn: z.object({ id: z.string() }) }).parse(value).turn.id);
            await Promise.all([codexTurnId, result]);
          } else {
            rpc.send({ type: "user", session_id: "", parent_tool_use_id: null, message: { role: "user", content: text } });
            await result;
          }
        } catch (error) {
          active.reject(error instanceof Error ? error : new Error("Could not start the harness turn"));
          await result.catch(() => undefined); // Preserve the original, explicitly returned failure.
          throw error;
        } finally { active = undefined; codexTurnId = undefined; }
      }
    },
    async interrupt() {
      const current = acpTurn ?? active?.promise;
      if (!current) throw new Error("No active turn to interrupt");
      if (acp) rpc.send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId } });
      else if (name === "claude") await rpc.control("interrupt");
      else {
        if (!codexTurnId) throw new Error("No active Codex turn was found");
        await rpc.request("turn/interrupt", { threadId: sessionId, turnId: await codexTurnId });
      }
      await bounded(current, 30_000, "Interruption was not confirmed; the harness may still be working");
    },
    stop() { stopping = true; rpc.stop(); },
  };
}
