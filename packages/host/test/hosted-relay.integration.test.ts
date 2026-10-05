import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createRelay } from "../../relay/src/server";
import { smokeRelay, waitForRelay } from "../../../scripts/smoke-relay";

// AC: A hosted relay can be verified without model credentials or exposing real conversation content.
// Behavior: Run the hosted probe through a local real relay -> pair, exchange synthetic messages, reconnect and revoke.
// @category: integration
// @dependency: phone protocol, relay, companion; synthetic harness boundary
// @complexity: medium
// ROI: 9
test("hosted smoke verifies the encrypted path and unchanged session through transport reconnect", async () => {
  const relay = createRelay();
  relay.server.listen(0, "127.0.0.1");
  await once(relay.server, "listening");
  const address = relay.server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const result = await smokeRelay(`ws://127.0.0.1:${address.port}`, AbortSignal.timeout(20_000), () => {});
    assert.equal(result.launches, 1);
    assert.equal(result.sends, 2);
    assert.ok(result.verified.includes("revocation"));
  } finally { await relay.close(); }
});

// AC: Cold-start failures remain visible, bounded and cancellable without creating a pairing.
// Behavior: Reject an HTTPS readiness probe -> report the failure and honor cancellation instead of continuing.
// @category: edge-case
// @dependency: external network boundary
// @complexity: low
// ROI: 8
test("hosted readiness reports failure and stops on cancellation", async () => {
  const stopped = new AbortController();
  const messages: string[] = [];
  await assert.rejects(waitForRelay("wss://test.onrender.com", stopped.signal, (message) => {
    messages.push(message);
    stopped.abort(new Error("Synthetic cancellation"));
  }, async (url) => {
    assert.equal(url, "https://test.onrender.com/");
    throw new Error("HTTP 503: warming up");
  }), /abort|Synthetic cancellation/i);
  assert.equal(messages.length, 1);
  assert.match(messages[0]!, /503: warming up/);
  await assert.rejects(waitForRelay("ws://public.example", stopped.signal, () => {}), /wss/);
});
