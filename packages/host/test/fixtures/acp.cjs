#!/usr/bin/env node
const { createInterface } = require("node:readline");
if (process.argv.includes("--version")) {
  console.log("GitHub Copilot CLI 1.0.91.");
  process.exit(0);
}
if (!process.argv.includes("--acp") || !process.argv.includes("--no-remote")) process.exit(2);
const send = (value) => process.stdout.write(JSON.stringify(value) + "\n");
const result = (id, value) => send({ jsonrpc: "2.0", id, result: value });
let prompt;
let interaction;
function finish(text, stopReason = "end_turn") {
  send({ jsonrpc: "2.0", method: "session/update", params: {
    sessionId: "fixture-session",
    update: { sessionUpdate: "usage_update", used: 42, size: 128000 },
  } });
  if (text) send({ jsonrpc: "2.0", method: "session/update", params: {
    sessionId: "fixture-session",
    update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
  } });
  result(prompt, { stopReason });
  prompt = undefined;
}
createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === "initialize") {
    if (!message.params.clientCapabilities.elicitation.form) process.exit(3);
    result(message.id, { protocolVersion: 1 });
  } else if (message.method === "session/new") {
    send({ jsonrpc: "2.0", method: "session/update", params: {
      sessionId: "fixture-session", update: { sessionUpdate: "available_commands_update" },
    } });
    result(message.id, { sessionId: "fixture-session" });
  } else if (message.method === "session/prompt") {
    prompt = message.id;
    const text = message.params.prompt[0].text;
    if (text === "question") {
      interaction = "question";
      send({ jsonrpc: "2.0", id: "question", method: "elicitation/create", params: {
        sessionId: "fixture-session", mode: "form", message: "Choose a color",
        requestedSchema: { type: "object", properties: {
          color: { type: "string", title: "Color", enum: ["red", "blue"] },
        }, required: ["color"] },
      } });
    } else if (text === "permission") {
      interaction = "permission";
      send({ jsonrpc: "2.0", id: "permission", method: "session/request_permission", params: {
        sessionId: "fixture-session", toolCall: { title: "Fixture operation" },
        options: [
          { optionId: "deny", name: "Deny", kind: "reject_once" },
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
        ],
      } });
    } else if (text === "wait") {
      send({ jsonrpc: "2.0", method: "session/update", params: {
        sessionId: "fixture-session", update: { sessionUpdate: "tool_call", title: "Waiting", status: "in_progress" },
      } });
    } else finish("reply");
  } else if (message.method === "session/cancel") {
    finish("", "cancelled");
  } else if (message.id === interaction) {
    if (message.error) finish("interaction failed", "refusal");
    else if (interaction === "question") finish(message.result.action === "accept" ? message.result.content.color : message.result.action);
    else finish(message.result.outcome.optionId);
  }
});
