import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";

export const PLAY_PACKAGE = "com.yonifra.agentrc";
const version = z.coerce.number().int().min(1).max(2_100_000_000);
const trackSchema = z.object({
  track: z.literal("internal"),
  releases: z.array(z.object({
    name: z.string().optional(),
    status: z.enum(["draft", "completed", "halted", "inProgress"]),
    versionCodes: z.array(z.string().regex(/^\d+$/)),
  }).passthrough()).optional(),
});

export function internalRelease(track: unknown, versionCode: number, rollout = false) {
  const current = trackSchema.parse(track);
  version.parse(versionCode);
  const releases = current.releases ?? [];
  if (releases.some((release) => release.versionCodes.some((code) => Number(code) >= versionCode))) {
    throw new Error("This versionCode is already used or older than the internal track. Start a new release workflow run.");
  }
  return {
    track: "internal",
    releases: [
      ...releases.filter((release) => release.status !== "draft" && (!rollout || release.status !== "completed")),
      { name: `Agent RC ${versionCode}`, status: rollout ? "completed" : "draft", versionCodes: [String(versionCode)] },
    ],
  };
}

export async function uploadRelease(aab: string, expectedVersion: number, accessToken: string, rollout = false,
  request: typeof fetch = fetch): Promise<void> {
  version.parse(expectedVersion);
  if (!accessToken) throw new Error("A short-lived Google Play access token is required");
  const bytes = await readFile(aab);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE}/edits`;
  async function api(url: string, method: string, body?: unknown): Promise<unknown> {
    const response = await request(url, {
      method, redirect: "error", signal: AbortSignal.timeout(120_000),
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const details = z.object({ error: z.object({ message: z.string() }) }).safeParse(await response.json());
      throw new Error(`Google Play ${response.status}: ${details.success ? details.data.error.message : response.statusText}`);
    }
    return response.status === 204 ? undefined : response.json();
  }
  const edit = z.object({ id: z.string().regex(/^[\w-]{1,256}$/) }).parse(await api(base, "POST", {}));
  let committed = false;
  try {
    const track = await api(`${base}/${edit.id}/tracks/internal`, "GET");
    const release = internalRelease(track, expectedVersion, rollout);
    const upload = await request(
      `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PLAY_PACKAGE}/edits/${edit.id}/bundles?uploadType=media`,
      {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(300_000),
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/octet-stream", "Content-Length": String(bytes.length) },
        body: new Uint8Array(bytes),
      },
    );
    const uploaded: unknown = await upload.json();
    if (!upload.ok) {
      const details = z.object({ error: z.object({ message: z.string() }) }).safeParse(uploaded);
      throw new Error(`Google Play bundle upload ${upload.status}: ${details.success ? details.data.error.message : upload.statusText}`);
    }
    const bundle = z.object({ versionCode: version, sha256: z.string().regex(/^[a-fA-F0-9]{64}$/) }).parse(uploaded);
    if (bundle.versionCode !== expectedVersion || bundle.sha256.toLowerCase() !== digest) {
      throw new Error("Google Play returned a different bundle version or SHA-256; refusing to commit the edit");
    }
    await api(`${base}/${edit.id}/tracks/internal`, "PUT", release);
    await api(`${base}/${edit.id}:validate`, "POST");
    // The draft track status prevents rollout; review deferral is only valid for rejected apps.
    await api(`${base}/${edit.id}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`, "POST");
    committed = true;
    console.log(`Google Play ${rollout ? "published" : "saved"} ${PLAY_PACKAGE} version ${expectedVersion} ${rollout
      ? "to internal testers" : "as an internal draft"} (SHA-256 ${digest}).`);
  } finally {
    if (!committed) {
      try { await api(`${base}/${edit.id}`, "DELETE"); }
      catch (error) {
        console.error(`Unconfirmed edit ${edit.id} could not be discarded: ${error instanceof Error ? error.message : "Google Play unavailable"}. Inspect Play Console before retrying.`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [aab, code] = process.argv.slice(2);
  if (!aab || !code) throw new Error("Usage: play-upload.ts <signed.aab> <versionCode>");
  const rollout = z.enum(["true", "false"]).default("false").parse(process.argv[4]) === "true";
  await uploadRelease(aab, version.parse(code), process.env.PLAY_ACCESS_TOKEN ?? "", rollout);
}
