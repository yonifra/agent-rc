import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyCertificateOutput } from "../../../scripts/verify-apk";

const require = createRequire(import.meta.url);

// AC: Android uses com.yonifra.agentrc and release signing survives Expo regeneration without embedding secrets.
// Behavior: Generate the Gradle signing mod twice, preserve adjacent code, and reject missing release versions.
// @category: integration
// @dependency: Expo config plugin
// @complexity: low
// ROI: 8
test("Android release identity, explicit versioning and idempotent signing configuration", async () => {
  const appRoot = fileURLToPath(new URL("../../../apps/mobile", import.meta.url));
  const run = (version?: string) => spawnSync(process.execPath, [
    "-e",
    `const config = require('expo/config').getConfig(${JSON.stringify(appRoot)}).exp; console.log(JSON.stringify({android:{package:config.android.package,versionCode:config.android.versionCode},ios:config.ios?.bundleIdentifier}))`,
  ], { encoding: "utf8", env: { ...process.env, AGENT_RC_PLAY_RELEASE: "1", ANDROID_VERSION_CODE: version } });
  const valid = run("301");
  assert.equal(valid.status, 0, valid.stderr);
  assert.deepEqual(JSON.parse(valid.stdout), { android: { package: "com.yonifra.agentrc", versionCode: 301 }, ios: "dev.yonifra.agentrc" });
  assert.notEqual(run().status, 0);
  assert.notEqual(run("2100000001").status, 0);
  assert.notEqual(run("0").status, 0);
  const plugin = require(fileURLToPath(new URL("../../../apps/mobile/plugins/with-upload-signing.cjs", import.meta.url)));
  const mod = plugin({ name: "Test", slug: "test" }).mods.android.appBuildGradle;
  const apply = async (contents: string) => (await mod({
    modRequest: { platform: "android", modName: "appBuildGradle" },
    modResults: { language: "groovy", contents },
  })).modResults.contents as string;
  const first = await apply("android { /* original template */ }\n");
  const second = await apply(first + "\n// other plugin output\n");
  assert.equal(second.match(/\/\/ agent-rc: upload-key signing/g)?.length, 1);
  assert.ok(second.endsWith("// other plugin output\n"));
  assert.ok(second.includes('throw new GradleException("Play signing requires: "'));
  assert.ok(second.includes("signingConfig signingConfigs.upload"));
  assert.ok(second.includes('storePassword System.getenv("ANDROID_UPLOAD_STORE_PASSWORD")'));
  await assert.rejects(apply("// agent-rc: upload-key signing\ntruncated"), /Incomplete/);
  const digest = "a".repeat(64);
  verifyCertificateOutput(`Signer #1 certificate SHA-256 digest: ${digest}`, digest);
  verifyCertificateOutput(`V2 Signer: certificate SHA-256 digest: ${digest}\nV3.1 Signer: certificate SHA-256 digest: ${digest}`, digest);
  assert.throws(() => verifyCertificateOutput(`V2 Signer: public key SHA-256 digest: ${digest}`, digest));
  assert.throws(() => verifyCertificateOutput(`V2 Signer: certificate SHA-256 digest: ${"b".repeat(64)}`, digest));
  assert.throws(() => verifyCertificateOutput(`Signer #1 certificate SHA-256 digest: ${digest}\nSigner #2 certificate SHA-256 digest: ${"b".repeat(64)}`, digest));
});
