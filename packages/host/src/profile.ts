import { randomBytes } from "node:crypto";
import { AsyncEntry } from "@napi-rs/keyring";
import { z } from "zod";
import { identity, pairingSchema, token, tokenSchema, type Pairing } from "@agent-rc/core";

export const profileSchema = z.strictObject({
  pairing: pairingSchema,
  identity: z.strictObject({ publicKey: tokenSchema, secretKey: tokenSchema }),
  hostToken: tokenSchema,
  phonePublicKey: tokenSchema.optional(),
  revoked: z.boolean(),
});
export type HostProfile = z.infer<typeof profileSchema>;
export function decodeProfile(value: string | null | undefined): HostProfile | undefined {
  return value == null ? undefined : profileSchema.parse(JSON.parse(value));
}
export function newProfile(hostName: string, relay: string): HostProfile {
  const own = identity(randomBytes);
  const pairing: Pairing = {
    version: 1, roomId: token(randomBytes), hostName, relay, hostPublicKey: own.publicKey,
    invite: token(randomBytes), phoneToken: token(randomBytes), expiresAt: Date.now() + 300_000,
  };
  return profileSchema.parse({ pairing, identity: own, hostToken: token(randomBytes), revoked: false });
}
export function keychain(profileName: string) {
  if (process.platform !== "darwin") throw new Error("Persistent companion identities currently require macOS Keychain; use --ephemeral only for disposable development");
  const entry = new AsyncEntry("agent-rc", profileName);
  return {
    async load(): Promise<HostProfile | undefined> {
      return decodeProfile(await entry.getPassword());
    },
    async save(profile: HostProfile): Promise<void> {
      await entry.setPassword(JSON.stringify(profileSchema.parse(profile)));
    },
  };
}
