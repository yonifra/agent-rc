import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { WebSocket } from "ws";
import { identity, seal, token, tokenHash } from "@agent-rc/core";
import { createRelay } from "../src/server";

// AC: Only authenticated endpoints can exchange opaque messages; notifications contain no session content.
// Behavior: Two endpoints join, forward ciphertext, register alerts and revoke access.
// @category: integration
// @dependency: local WebSocket relay
// @complexity: medium
// ROI: 9
test("relay authenticates roles, forwards only opaque envelopes and revokes both connections", async () => {
  const pushes: unknown[] = [];
  const signals: AbortSignal[] = [];
  let notified!: () => void;
  const notification = new Promise<void>((resolve) => { notified = resolve; });
  const relay = createRelay({ push: async (token, room, kind, signal) => {
    pushes.push([token, room, kind]); signals.push(signal); notified();
  } });
  relay.server.listen(0, "127.0.0.1");
  await once(relay.server, "listening");
  const address = relay.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const url = base.replace("http:", "ws:") + "/relay";
  const clients: WebSocket[] = [];
  const receive = async (client: WebSocket) => {
    const [data] = await once(client, "message", { signal: AbortSignal.timeout(3000) });
    return JSON.parse(String(data)) as Record<string, unknown>;
  };
  const request = async (client: WebSocket, value: unknown) => {
    const response = receive(client);
    client.send(JSON.stringify(value));
    return response;
  };
  const connect = async () => {
    const client = new WebSocket(url, { origin: base });
    clients.push(client);
    await once(client, "open");
    return client;
  };
  try {
    assert.equal((await fetch(base + "/healthz")).status, 200);
    const roomId = token(randomBytes);
    const hostToken = token(randomBytes);
    const phoneToken = token(randomBytes);
    const host = await connect();
    assert.equal((await request(host, {
      type: "join", role: "host", roomId, token: hostToken, phoneTokenHash: tokenHash(phoneToken),
    })).type, "joined");
    const bad = await connect();
    assert.equal((await request(bad, {
      type: "join", role: "phone", roomId, token: token(randomBytes),
    })).code, "UNAUTHORIZED");
    const phone = await connect();
    assert.equal((await request(phone, { type: "join", role: "phone", roomId, token: phoneToken })).type, "joined");
    const box = seal(identity(randomBytes), identity(randomBytes).publicKey, { secret: "not visible at the relay" }, randomBytes);
    const forwarded = receive(phone);
    host.send(JSON.stringify({ type: "box", box }));
    assert.deepEqual(await forwarded, { type: "box", box });
    assert.equal((await request(phone, { type: "notify", kind: "input" })).code, "FORBIDDEN");
    assert.equal((await request(phone, { type: "push", token: "ExpoPushToken[test-token]" })).type, "pushConfigured");
    host.send(JSON.stringify({ type: "notify", kind: "input" }));
    await notification;
    assert.deepEqual(pushes, [["ExpoPushToken[test-token]", roomId, "input"]]);
    assert.equal(signals[0]?.aborted, false);
    const closed = once(phone, "close");
    host.send(JSON.stringify({ type: "revoke" }));
    await closed;
    const reconnect = await connect();
    assert.equal((await request(reconnect, { type: "join", role: "phone", roomId, token: phoneToken })).code, "HOST_OFFLINE");
  } finally {
    for (const client of clients) client.terminate();
    await relay.close();
  }
  assert.equal(signals[0]?.aborted, true, "closing the relay cancels provider requests");
});
