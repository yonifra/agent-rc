import assert from "node:assert/strict";
import test from "node:test";
import { ACTIVITY_CHANNEL } from "@agent-rc/core";
import { expoPush } from "../src/push";

// AC: Job-complete/input-required push notifications use sound/vibration channels without private conversation content.
// Behavior: Invoke the shared relay/launcher sender -> accept only successful Expo tickets and surface credential failures.
// @category: integration
// @dependency: Expo push API contract
// @complexity: low
// ROI: 9
test("Expo push uses content-free high-priority notifications and rejects failed tickets", async () => {
  const sent: { headers: Headers; body: Record<string, unknown> }[] = [];
  const request: typeof fetch = async (_url, options) => {
    assert.equal(String(_url), "https://exp.host/--/api/v2/push/send");
    sent.push({ headers: new Headers(options?.headers), body: JSON.parse(String(options?.body)) });
    return Response.json({ data: { status: "ok", id: "synthetic-ticket" } });
  };
  const signal = new AbortController().signal;
  const push = expoPush({}, request)!;
  for (const kind of ["input", "complete", "failure"] as const) await push("ExponentPushToken[fixture]", "opaque-room", kind, signal);
  assert.equal(sent.length, 3);
  for (const item of sent) {
    assert.equal(item.body.channelId, ACTIVITY_CHANNEL);
    assert.equal(item.body.sound, "default");
    assert.equal(item.body.priority, "high");
    assert.equal(item.headers.has("Authorization"), false);
    assert.deepEqual(Object.keys(item.body.data as object).sort(), ["kind", "roomId", "source"]);
  }
  await expoPush({ EXPO_ACCESS_TOKEN: "synthetic" }, request)!("ExponentPushToken[fixture]", "opaque-room", "input", signal);
  assert.equal(sent.at(-1)!.headers.get("Authorization"), "Bearer synthetic");
  assert.equal(expoPush({ DISABLE_PUSH: "1" }, request), undefined);
  const rejected = expoPush({}, async () => Response.json({ data: { status: "error", details: { error: "InvalidCredentials" } } }))!;
  await assert.rejects(rejected("ExponentPushToken[fixture]", "opaque-room", "complete", signal), /InvalidCredentials/);
});
