import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

// AC: Local emulator pairing works without permitting cleartext hosted relays or weakening TLS.
// Behavior: Apply Expo native mods -> generated manifest and network policy enforce local-only exceptions.
// @category: integration
// @dependency: Expo config plugins
// @complexity: low
// ROI: 8
test("Android network policy permits only the core's explicit local development hosts", async () => {
  const plugin = require(fileURLToPath(new URL("../../../apps/mobile/plugins/with-local-relay.cjs", import.meta.url)));
  const mods = plugin({ name: "Test", slug: "test" }).mods.android;
  const manifest = { manifest: { application: [{ $: { "android:name": ".MainApplication" } }] } };
  const result = await mods.manifest({
    modRequest: { platform: "android", modName: "manifest" }, modResults: manifest,
  });
  assert.equal(result.modResults.manifest.application[0].$["android:networkSecurityConfig"], "@xml/agent_rc_network_security");
  const directory = await mkdtemp(join(tmpdir(), "agent-rc-network-test-"));
  try {
    await mods.dangerous({
      modRequest: { platform: "android", modName: "dangerous", platformProjectRoot: directory },
    });
    const xml = await readFile(join(directory, "app/src/main/res/xml/agent_rc_network_security.xml"), "utf8");
    assert.ok(xml.includes('<base-config cleartextTrafficPermitted="false" />'));
    assert.deepEqual([...xml.matchAll(/<domain includeSubdomains="false">([^<]+)<\/domain>/g)].map((match) => match[1]),
      ["localhost", "127.0.0.1", "::1", "10.0.2.2"]);
    assert.equal((xml.match(/<domain /g) ?? []).length, 4);
    assert.ok(!xml.includes("<trust-anchors>"));
  } finally { await rm(directory, { recursive: true }); }
});

// AC: Supply valid original app icons and a Play feature graphic.
// Behavior: Read the delivered PNGs -> native and store assets meet dimensions and transparency rules.
// @category: core-functionality
// @dependency: none
// @complexity: low
// ROI: 7
test("native and Play branding have the required PNG dimensions and opacity", async () => {
  for (const [file, width, height, colorType] of [
    ["apps/mobile/assets/icon.png", 1024, 1024, 2],
    ["apps/mobile/assets/adaptive-foreground.png", 1024, 1024, 6],
    ["apps/mobile/assets/notification-icon.png", 96, 96, 6],
    ["store/google-play/icon.png", 512, 512, 2],
    ["store/google-play/feature-graphic.png", 1024, 500, 2],
  ] as const) {
    const png = await readFile(new URL(`../../../${file}`, import.meta.url));
    assert.equal(png.subarray(1, 4).toString(), "PNG", file);
    assert.equal(png.readUInt32BE(16), width, file);
    assert.equal(png.readUInt32BE(20), height, file);
    assert.equal(png[25], colorType, file);
  }
});
