import { writeFileSync } from "node:fs";
import { joinSession } from "@github/copilot-sdk/extension";

const output = new URL("../../../attachment.json", import.meta.url);
const evidence = { promptSessionId: null, joinedSessionId: null, assistantEvents: 0 };
const save = () => writeFileSync(output, JSON.stringify(evidence));
const session = await joinSession({
  hooks: {
    onUserPromptSubmitted: (_input, invocation) => {
      evidence.promptSessionId = invocation.sessionId;
      save();
    },
    onPreToolUse: () => ({
      permissionDecision: "deny",
      permissionDecisionReason: "The runtime probe must not execute tools",
    }),
  },
});
evidence.joinedSessionId = session.sessionId;
save();
session.on("assistant.message", () => {
  evidence.assistantEvents += 1;
  save();
});
