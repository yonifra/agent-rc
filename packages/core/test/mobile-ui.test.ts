import assert from "node:assert/strict";
import test from "node:test";
import { type PhoneState, type SessionSummary } from "../src";
import { TailFollow, usageText, visibleMessages } from "../../../apps/mobile/src/conversation-state";
import { ActivityTracker } from "../../../apps/mobile/src/alert-state";
import { projectGroups } from "../../../apps/mobile/src/navigation";

const summary = (id: string, status: SessionSummary["status"], name = "example", harness: SessionSummary["harness"] = "copilot"): SessionSummary =>
  ({ id, name, harness, status, version: "fixture", detail: "",
    capabilities: { send: true, interrupt: true, permissions: true, questions: true, note: "fixture" } });
const state = (sessions: SessionSummary[], selected?: string, assistant = "message-1", bootId = "boot-1"): PhoneState => ({
  status: "online", notifications: false,
  snapshot: { bootId, hostName: "Example", sessions, selected: selected ? {
    ...sessions.find((s) => s.id === selected)!, requests: [], truncated: false,
    messages: [{ id: assistant, role: "assistant", at: 1, text: "Synthetic output" }],
  } : null },
});

// AC: Streaming follows the tail smoothly unless the user scrolls up, until they return to the bottom.
// Behavior: Content/keyboard changes never alter user intent; only user movement or an explicit resume does.
// @category: core-functionality
// @dependency: none
// @complexity: low
// ROI: 9
test("tail following survives streaming and keyboard resize without pulling readers down", () => {
  const tail = new TailFollow();
  tail.content = 1000; tail.viewport = 400; tail.scroll(600);
  tail.content = 1300; tail.scroll(600);
  assert.equal(tail.following, true, "content growth is not a user scrolling up");
  tail.begin(); tail.scroll(570); tail.end();
  assert.equal(tail.following, false);
  tail.content = 1600; tail.viewport = 260; tail.scroll(570);
  assert.equal(tail.following, false, "keyboard and streaming must not resume following");
  assert.equal(tail.offset, 570);
  tail.begin(); tail.scroll(1200); tail.end();
  assert.equal(tail.following, false, "still reading above the bottom");
  tail.begin(); tail.scroll(tail.target); tail.end();
  assert.equal(tail.following, true);
  tail.begin(); tail.scroll(tail.offset - 3); tail.end();
  assert.equal(tail.following, false, "even a small upward gesture pauses");
  tail.resume();
  assert.equal(tail.following, true);
});

// AC: Completion/input alerts happen once and never replay on session switches or reconnection.
// Behavior: Observe authoritative state and command acknowledgements in either order -> one notice per event.
// @category: core-functionality
// @dependency: phone state contract
// @complexity: medium
// ROI: 9
test("activity notices ignore replay and navigation, and reconcile fast command completion", () => {
  const tracker = new ActivityTracker();
  assert.deepEqual(tracker.observe("room", state([summary("a", "idle"), summary("b", "idle")], "a")), []);
  assert.deepEqual(tracker.observe("room", state([summary("a", "idle"), summary("b", "idle")], "b", "message-b")), []);
  tracker.sent("room", "a");
  tracker.observe("room", state([summary("a", "running")], "a"));
  assert.deepEqual(tracker.completed("room", "a").map((n) => n.kind), ["complete"]);
  assert.deepEqual(tracker.observe("room", state([summary("a", "idle")], "a", "message-2")), []);
  tracker.sent("room", "a");
  tracker.observe("room", state([summary("a", "running")], "a", "message-2"));
  assert.deepEqual(tracker.observe("room", state([summary("a", "waiting")], "a", "message-2")).map((n) => n.kind), ["input"]);
  assert.deepEqual(tracker.observe("room", state([summary("a", "waiting")], "a", "message-2")), []);
  assert.deepEqual(tracker.observe("room", state([summary("a", "idle")], "a", "message-3")).map((n) => n.kind), ["complete"]);
  assert.deepEqual(tracker.completed("room", "a"), []);
  tracker.sent("room", "a");
  assert.equal(tracker.completed("room", "a").length, 1, "fast reply still produces a completion alert");
  assert.deepEqual(tracker.observe("room", state([summary("a", "idle")], "a", "message-4")), []);
  tracker.observe("room", { status: "offline", notifications: false });
  assert.deepEqual(tracker.observe("room", state([summary("a", "idle")], "a", "message-4")), []);
  assert.deepEqual(tracker.observe("room", state([summary("a", "waiting")], "a", "message-4", "boot-2")), []);
});

// AC: Repository/session navigation has a stable order while sessions change status.
// Behavior: Group names and stable session identities rather than sorting by rapidly changing activity.
// @category: core-functionality
// @dependency: session summary
// @complexity: low
// ROI: 8
test("project groups keep independent harness sessions stable during activity changes", () => {
  const sessions = [summary("c", "idle", "tools"), summary("b", "waiting", "app", "copilot"), summary("a", "running", "app", "codex")];
  const order = (values: SessionSummary[]) => projectGroups(values).map((g) => [g.name, g.sessions.map((s) => s.id)]);
  assert.deepEqual(order(sessions), [["app", ["a", "b"]], ["tools", ["c"]]]);
  assert.deepEqual(order(sessions.map((s) => ({ ...s, status: "idle" }))), order(sessions));
});

test("conversation keeps user-facing messages and reports compact usage", () => {
  const messages = [
    { id: crypto.randomUUID(), role: "user" as const, at: 1, text: "Do it" },
    { id: crypto.randomUUID(), role: "activity" as const, at: 2, text: "Read file" },
    { id: crypto.randomUUID(), role: "assistant" as const, at: 3, text: "Done" },
  ];
  assert.deepEqual(visibleMessages(messages).map((message) => message.role), ["user", "assistant"]);
  assert.equal(usageText({ totalTokens: 123 }), "123 tokens");
  assert.equal(usageText({ totalTokens: 12, cost: { amount: 0.0042, currency: "USD" } }), "12 tokens / USD 0.0042");
});
