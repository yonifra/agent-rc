import assert from "node:assert/strict";
import test from "node:test";
import { decodeProfile, newProfile } from "../src/profile";

// AC: Only an absent Keychain value permits first-run enrollment; saved or corrupt identities are not silently replaced.
// Behavior: Decode missing, persisted, revoked and malformed credentials -> preserve trust or report failure.
// @category: core-functionality
// @dependency: profile schema
// @complexity: low
// ROI: 9
test("profile decoding handles both absent keyring values and preserves persisted trust", () => {
  assert.equal(decodeProfile(null), undefined);
  assert.equal(decodeProfile(undefined), undefined);
  const profile = { ...newProfile("Test computer", "wss://relay.example"), phonePublicKey: "a".repeat(64) };
  assert.deepEqual(decodeProfile(JSON.stringify(profile)), profile);
  assert.equal(decodeProfile(JSON.stringify({ ...profile, revoked: true }))?.revoked, true);
  for (const value of ["", "null", "{}", "{invalid"]) assert.throws(() => decodeProfile(value));
});
