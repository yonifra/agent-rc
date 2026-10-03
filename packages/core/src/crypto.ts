import nacl from "tweetnacl";
import { z } from "zod";

export const MAX_FRAME_BYTES = 2_000_000;
export const MAX_PLAINTEXT_BYTES = 750_000;
export type RandomBytes = (length: number) => Uint8Array;
export const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const boxSchema = z.strictObject({
  sender: tokenSchema,
  nonce: z.string().regex(/^[a-f0-9]{48}$/),
  ciphertext: z.string().min(32).max(MAX_PLAINTEXT_BYTES * 2 + 32).regex(/^(?:[a-f0-9]{2})+$/),
});
export type Box = z.infer<typeof boxSchema>;
// ponytail: static box keys lack forward secrecy; a reviewed ephemeral handshake is the upgrade path.
export type Identity = { publicKey: string; secretKey: string };

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function unhex(value: string): Uint8Array {
  if (!/^(?:[a-f0-9]{2})+$/.test(value)) throw new Error("Invalid hex encoding");
  return Uint8Array.from(value.match(/../g)!, (byte) => Number.parseInt(byte, 16));
}

export function identity(random: RandomBytes): Identity {
  const pair = nacl.box.keyPair.fromSecretKey(random(32));
  return { publicKey: hex(pair.publicKey), secretKey: hex(pair.secretKey) };
}

export function token(random: RandomBytes): string {
  const value = random(32);
  if (value.length !== 32) throw new Error("Random source returned the wrong length");
  return hex(value);
}

export function tokenHash(value: string): string {
  return hex(nacl.hash(unhex(tokenSchema.parse(value))).slice(0, 32));
}

function peerKey(own: Identity, peer: string): Uint8Array {
  const key = unhex(tokenSchema.parse(peer));
  const shared = nacl.scalarMult(unhex(tokenSchema.parse(own.secretKey)), key);
  if (nacl.verify(shared, new Uint8Array(32))) throw new Error("Invalid low-order peer key");
  return key;
}

export function seal(own: Identity, recipient: string, body: unknown, random: RandomBytes): Box {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  if (bytes.length > MAX_PLAINTEXT_BYTES) throw new Error("Message exceeds the encrypted payload limit");
  const nonce = random(nacl.box.nonceLength);
  const encrypted = nacl.box(bytes, nonce, peerKey(own, recipient), unhex(own.secretKey));
  return { sender: own.publicKey, nonce: hex(nonce), ciphertext: hex(encrypted) };
}

export function open<T>(own: Identity, sender: string, input: unknown, schema: z.ZodType<T>): T {
  const box = boxSchema.parse(input);
  if (box.sender !== sender) throw new Error("Unexpected peer identity");
  const bytes = nacl.box.open(unhex(box.ciphertext), unhex(box.nonce), peerKey(own, sender), unhex(own.secretKey));
  if (!bytes) throw new Error("Encrypted message authentication failed");
  if (bytes.length > MAX_PLAINTEXT_BYTES) throw new Error("Decrypted message is too large");
  return schema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
}
