import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { z } from "zod";
import { identity, open, seal, Sequence, token, MAX_PLAINTEXT_BYTES, relayUrlSchema, PhoneClient } from "../src/index";

// AC: The relay cannot read or forge session content or control messages.
// Behavior: Authenticated peers exchange data; substitution, reflection, tampering and replay fail.
// @category: integration
// @dependency: TweetNaCl
// @complexity: medium
// ROI: 10
test("encrypted peer identity, direction, limits and sequence are enforced", () => {
  const host = identity(randomBytes);
  const phone = identity(randomBytes);
  const other = identity(randomBytes);
  const schema = z.strictObject({ from: z.literal("phone"), text: z.string() });
  const data = { from: "phone", text: "A private instruction: \u05e9\u05dc\u05d5\u05dd" };
  const box = seal(phone, host.publicKey, data, randomBytes);
  assert.deepEqual(open(host, phone.publicKey, box, schema), data);
  assert.ok(!JSON.stringify(box).includes("private instruction"));
  assert.throws(() => open(other, phone.publicKey, box, schema));
  assert.throws(() => open(host, other.publicKey, box, schema));
  assert.throws(() => open(host, phone.publicKey, { ...box, nonce: token(randomBytes).slice(0, 48) }, schema));
  const changed = (box.ciphertext[0] === "0" ? "1" : "0") + box.ciphertext.slice(1);
  assert.throws(() => open(host, phone.publicKey, { ...box, ciphertext: changed }, schema));
  assert.throws(() => open(host, phone.publicKey, box, z.object({ from: z.literal("host") })));
  assert.throws(() => seal(phone, "0".repeat(64), data, randomBytes), /low-order/);
  assert.throws(() => seal(phone, "01" + "00".repeat(31), data, randomBytes), /low-order/);
  assert.throws(() => seal(phone, host.publicKey, "x".repeat(MAX_PLAINTEXT_BYTES), randomBytes));
  const sequence = new Sequence();
  sequence.accept(1);
  assert.throws(() => sequence.accept(1));
  assert.throws(() => sequence.accept(3));
  sequence.accept(2);
  assert.equal(sequence.next(), 1);
  assert.ok(relayUrlSchema.safeParse("wss://relay.example").success);
  assert.ok(relayUrlSchema.safeParse("ws://10.0.2.2:8787").success);
  assert.ok(!relayUrlSchema.safeParse("ws://relay.example").success);
  assert.ok(!relayUrlSchema.safeParse("wss://token@relay.example").success);
  const client = new PhoneClient({
    version: 1, roomId: token(randomBytes), hostName: "Test", relay: "wss://relay.example",
    hostPublicKey: host.publicKey, invite: token(randomBytes), phoneToken: token(randomBytes), expiresAt: Date.now() + 1000,
  }, phone, () => { throw new Error("Native random source unavailable"); },
  () => { throw new Error("Must not attempt transport without secure randomness"); },
  () => {}, () => {}, async () => {});
  client.start();
  assert.equal(client.state.status, "error");
  assert.equal(client.state.error, "Native random source unavailable");
  client.stop();
});
