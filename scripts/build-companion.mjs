import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

if (process.platform !== "darwin" || !["arm64", "x64"].includes(process.arch)) {
  throw new Error("Build the companion on an Apple Silicon or Intel Mac.");
}
const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "dist/companion");
await mkdir(output, { recursive: true });
const stage = await mkdtemp(join(output, "build-"));
const app = join(stage, "Agent RC Companion.app");
const contents = join(app, "Contents");
const resources = join(contents, "Resources");
const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: "inherit" });
const version = "24.21.0";
const checksums = {
  arm64: "bed7eea5325e1108f32ce5228ddd6a5f0f08a499ee42aa7442aea583702f6057",
  x64: "1462cb3b3046b815cf8ea436d3da450ec1a9f11dac7e5a46b0ada5305d7e8097",
};
try {
  await mkdir(join(contents, "MacOS"), { recursive: true });
  await mkdir(join(resources, "runtime/bin"), { recursive: true });
  await mkdir(join(resources, "backend"), { recursive: true });
  const archive = `node-v${version}-darwin-${process.arch}.tar.gz`;
  const tarball = join(output, archive);
  try { await readFile(tarball); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    const download = join(stage, archive);
    run("curl", ["--fail", "--silent", "--show-error", "--location", "--max-time", "180",
      `https://nodejs.org/dist/v${version}/${archive}`, "--output", download]);
    await rename(download, tarball);
  }
  const digest = createHash("sha256").update(await readFile(tarball)).digest("hex");
  if (digest !== checksums[process.arch]) throw new Error(`Node archive checksum mismatch. Remove ${tarball} and rebuild.`);
  run("tar", ["-xzf", tarball, "-C", stage]);
  const nodeRoot = join(stage, archive.replace(".tar.gz", ""));
  await cp(join(nodeRoot, "bin/node"), join(resources, "runtime/bin/node"));
  await cp(join(nodeRoot, "LICENSE"), join(resources, "runtime/LICENSE"));

  const bundled = await build({
    absWorkingDir: root, entryPoints: ["packages/host/src/cli.ts"],
    bundle: true, platform: "node", format: "cjs", target: "node24",
    outfile: join(resources, "backend/host.cjs"),
    external: ["@napi-rs/keyring"], metafile: true,
  });
  const modules = join(resources, "backend/node_modules/@napi-rs");
  await mkdir(modules, { recursive: true });
  await cp(join(root, "node_modules/@napi-rs/keyring"), join(modules, "keyring"), { recursive: true });
  const binding = `keyring-darwin-${process.arch}`;
  await cp(join(root, "node_modules/@napi-rs", binding), join(modules, binding), { recursive: true });

  const packages = new Set(["@napi-rs/keyring"]);
  for (const input of Object.keys(bundled.metafile.inputs)) {
    const match = input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
    if (match) packages.add(match[1]);
  }
  const notices = [];
  for (const name of [...packages].sort()) {
    const directory = join(root, "node_modules", name);
    const metadata = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
    notices.push(`=== ${name} ${metadata.version} (${metadata.license ?? "see source notices"}) ===`);
    const files = (await readdir(directory)).filter((name) => /^(LICENSE|COPYING|NOTICE|AUTHORS)/i.test(name));
    if (!files.length) throw new Error(`Missing redistribution notice for ${name}`);
    for (const file of files) notices.push(await readFile(join(directory, file), "utf8"));
  }
  await writeFile(join(resources, "THIRD-PARTY-NOTICES.txt"), notices.join("\n\n"));
  await cp(join(root, "apps/companion/Info.plist"), join(contents, "Info.plist"));
  const sources = (await readdir(join(root, "apps/companion/Sources")))
    .filter((name) => name.endsWith(".swift")).map((name) => join(root, "apps/companion/Sources", name));
  run("xcrun", ["swiftc", "-parse-as-library", "-swift-version", "5", "-O",
    "-target", `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos13.5`,
    "-framework", "SwiftUI", "-framework", "AppKit", "-framework", "CoreImage",
    ...sources, "-o", join(contents, "MacOS/AgentRC")]);
  const icons = join(stage, "AppIcon.iconset");
  await mkdir(icons);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      run("sips", ["-z", String(size * scale), String(size * scale),
        join(root, "apps/mobile/assets/icon.png"), "--out",
        join(icons, `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`)]);
    }
  }
  run("xcrun", ["iconutil", "-c", "icns", icons, "-o", join(resources, "AppIcon.icns")]);
  run("codesign", ["--force", "--sign", "-", "--timestamp=none",
    "--identifier", "com.yonifra.agentrc.companion.runtime", join(resources, "runtime/bin/node")]);
  run("codesign", ["--force", "--sign", "-", "--timestamp=none",
    join(modules, binding, `keyring.darwin-${process.arch}.node`)]);
  run("codesign", ["--force", "--sign", "-", "--timestamp=none", app]);
  run("codesign", ["--verify", "--deep", "--strict", app]);
  // Replace only this build's named output, never a user's installed application.
  const destination = resolve(output, "Agent RC Companion.app");
  await rm(destination, { recursive: true, force: true });
  await rename(app, destination);
  const zip = join(output, `Agent-RC-Companion-macos-${process.arch}.zip`);
  await rm(zip, { force: true });
  run("ditto", ["-c", "-k", "--keepParent", destination, zip]);
  console.log(`\nBuilt ${destination}\nArchive: ${zip}\nLocal ad-hoc signature only; Developer ID signing and notarization are required for normal external distribution.`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
