import assert from "node:assert/strict";
import test from "node:test";
import { dictatedDraft, speechOptions } from "../../../apps/mobile/src/speech";

// AC: Dictation edits an unsent draft; cloud recognition requires explicit consent.
// Behavior: Missing on-device support fails closed; consent permits the native cloud path.
// @category: core-functionality
// @dependency: none
// @complexity: low
// ROI: 10
test("speech cannot silently fall back to cloud or discard the existing draft", () => {
  assert.equal(speechOptions("en-US", true, false).requiresOnDeviceRecognition, true);
  assert.throws(() => speechOptions("en-US", false, false), /explicitly opt/);
  assert.equal(speechOptions("en-US", false, true).requiresOnDeviceRecognition, false);
  assert.deepEqual(speechOptions("en-US", true, false).recordingOptions, { persist: false });
  assert.throws(() => speechOptions("", true, true));
  assert.equal(dictatedDraft("Existing draft ", "new speech", 100), "Existing draft new speech");
  assert.throws(() => dictatedDraft("keep this", " overflowing", 10));
});
