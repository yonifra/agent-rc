import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { internalRelease, PLAY_PACKAGE, uploadRelease } from "../../../scripts/play-upload";

// AC: Automated uploads may replace the internal draft, never production or an in-review release.
// Behavior: Preserve completed releases, verify the uploaded bytes, then validate and commit only the internal draft.
// @category: integration
// @dependency: Google Play API contract
// @complexity: medium
// ROI: 9
test("Play publishing preserves live releases and refuses a mismatched bundle before commit", async () => {
  const active = { name: "Internal testers", status: "completed", versionCodes: ["101"] };
  const track = { track: "internal", releases: [active, { status: "draft", versionCodes: ["201"] }] };
  const updated = internalRelease(track, 301);
  assert.deepEqual(updated.releases, [active, { name: "Agent RC 301", status: "draft", versionCodes: ["301"] }]);
  assert.deepEqual(internalRelease(track, 301, true).releases,
    [active, { name: "Agent RC 301", status: "completed", versionCodes: ["301"] }]);
  assert.throws(() => internalRelease(track, 201));
  assert.throws(() => internalRelease({ track: "production" }, 301));

  const directory = await mkdtemp(join(tmpdir(), "agent-rc-play-test-"));
  const aab = join(directory, "test.aab");
  const bytes = Buffer.from("synthetic bundle for API contract verification");
  await writeFile(aab, bytes);
  const digest = createHash("sha256").update(bytes).digest("hex");
  try {
    for (const valid of [true, false]) {
      const calls: { url: string; method?: string; body?: unknown }[] = [];
      const api: typeof fetch = async (input, options) => {
        const url = String(input);
        assert.equal(new URL(url).hostname, "androidpublisher.googleapis.com");
        assert.ok(url.includes(`/applications/${PLAY_PACKAGE}/edits`));
        assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer synthetic-token");
        calls.push({ url, method: options?.method, body: options?.body });
        if (new URL(url).searchParams.has("changesNotSentForReview")) {
          return Response.json({ error: { message: "Changes are sent for review automatically. The query parameter changesNotSentForReview must not be set." } }, { status: 400 });
        }
        let result: unknown = {};
        if (url.endsWith("/edits")) result = { id: "test-edit" };
        else if (url.endsWith("/tracks/internal") && options?.method === "GET") result = track;
        else if (url.includes("/bundles?")) {
          assert.deepEqual(Buffer.from(options?.body as Uint8Array), bytes);
          result = { versionCode: 301, sha256: valid ? digest : "0".repeat(64) };
        }
        return Response.json(result);
      };
      if (valid) {
        await uploadRelease(aab, 301, "synthetic-token", false, api);
        const put = calls.find((call) => call.method === "PUT");
        assert.ok(put);
        assert.ok(put.url.endsWith("/tracks/internal"));
        assert.deepEqual(JSON.parse(String(put.body)), updated);
        assert.ok(calls.at(-1)?.url.endsWith(":commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW"));
        assert.equal(calls.some((call) => call.method === "DELETE"), false);
      } else {
        await assert.rejects(uploadRelease(aab, 301, "synthetic-token", false, api), /different bundle/);
        assert.equal(calls.some((call) => call.url.includes(":commit")), false);
        assert.equal(calls.at(-1)?.method, "DELETE");
      }
    }
  } finally { await rm(directory, { recursive: true }); }
});
