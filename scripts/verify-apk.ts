import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

export function verifyCertificateOutput(output: string, expected: string): void {
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error("Invalid expected certificate digest");
  const digests = [...output.matchAll(/certificate SHA-256 digest: ([a-f0-9]{64})\r?$/gmi)]
    .map((match) => match[1]!.toLowerCase());
  if (!digests.length || digests.some((digest) => digest !== expected)) {
    throw new Error("APK signer does not match the expected upload certificate");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [apksigner, apk, certificate] = process.argv.slice(2);
  if (!apksigner || !apk || !certificate) throw new Error("Usage: verify-apk.ts <apksigner> <apk> <upload-cert.der>");
  const expected = createHash("sha256").update(await readFile(certificate)).digest("hex");
  const result = await promisify(execFile)(apksigner, ["verify", "--verbose", "--print-certs", apk], {
    timeout: 120_000, maxBuffer: 1_000_000,
  });
  verifyCertificateOutput(result.stdout, expected);
  console.log(`APK signature verified against upload certificate SHA-256 ${expected}`);
}
