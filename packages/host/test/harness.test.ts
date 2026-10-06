import assert from "node:assert/strict";
import { chmod, copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { startHarness, type Answer } from "../src/harness";

// AC: Native question/permission responses and interruption reach the same running harness.
// Behavior: The real JSONL driver exchanges structured interactions with an executable ACP fixture.
// @category: integration
// @dependency: local child process and ACP contract
// @complexity: medium
// ROI: 9
test("ACP driver handles initial events, question acceptance/decline, permissions, and cancellation", async () => {
  const directory = await mkdtemp(join(tmpdir(), "agent-rc-acp-contract-"));
  const path = process.env.PATH;
  let adapter: Awaited<ReturnType<typeof startHarness>> | undefined;
  try {
    await writeFile(join(directory, "package.json"), '{"type":"commonjs"}');
    await copyFile(fileURLToPath(new URL("./fixtures/acp.cjs", import.meta.url)), join(directory, "copilot"));
    await chmod(join(directory, "copilot"), 0o755);
    process.env.PATH = `${directory}:${path}`;
    const replies: string[] = [];
    const problems: string[] = [];
    const usage: number[] = [];
    let answer: Answer = { answers: { color: "blue" } };
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => { started = resolve; });
    adapter = await startHarness("copilot", directory, {
      assistant: (text) => replies.push(text),
      activity: (text) => {
        if (text.startsWith("Waiting")) started();
        if (text.includes("Unsupported")) problems.push(text);
      },
      usage: (value) => usage.push(value.totalTokens),
      request: async (request) => {
        assert.ok(request.kind === "question" || request.kind === "permission");
        return answer;
      },
      ended: () => {},
    });
    await adapter.send("question");
    assert.equal(replies.at(-1), "blue");
    answer = { choiceId: "decline" };
    await adapter.send("question");
    assert.equal(replies.at(-1), "decline");
    answer = { choiceId: "deny" };
    await adapter.send("permission");
    assert.equal(replies.at(-1), "deny");
    answer = { choiceId: "allow" };
    await adapter.send("permission");
    assert.equal(replies.at(-1), "allow");
    const active = adapter.send("wait");
    await waiting;
    await adapter.interrupt();
    await active;
    await adapter.send("after interruption");
    assert.equal(replies.at(-1), "reply");
    assert.equal(usage.at(-1), 42);
    assert.deepEqual(problems, []);
  } finally {
    adapter?.stop();
    process.env.PATH = path;
    await rm(directory, { recursive: true });
  }
});
