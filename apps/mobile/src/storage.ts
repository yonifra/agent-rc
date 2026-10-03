import * as SecureStore from "expo-secure-store";
import { z } from "zod";
import { MAX_TEXT, pairingSchema, tokenSchema } from "@agent-rc/core";

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const savedPhoneSchema = z.strictObject({
  pairing: pairingSchema,
  identity: z.strictObject({ publicKey: tokenSchema, secretKey: tokenSchema }),
  trusted: z.boolean(), revoked: z.boolean(),
  pushToken: z.string().max(200).optional(),
});
export type SavedPhone = z.infer<typeof savedPhoneSchema>;
const indexSchema = z.array(tokenSchema).max(16).refine((ids) => new Set(ids).size === ids.length);
const INDEX = "agentrc.hosts";
const key = (roomId: string) => `agentrc.pair.${tokenSchema.parse(roomId)}`;
async function ids(): Promise<string[]> {
  const data = await SecureStore.getItemAsync(INDEX, options);
  return data === null ? [] : indexSchema.parse(JSON.parse(data));
}
let writes: Promise<unknown> = Promise.resolve();
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = writes.then(operation);
  writes = result.catch(() => undefined); // Keep the queue usable; the caller still receives the failure.
  return result;
}
export async function loadPhones(): Promise<SavedPhone[]> {
  return Promise.all((await ids()).map(async (id) => {
    const value = await SecureStore.getItemAsync(key(id), options);
    if (value === null) throw new Error("A saved pairing is missing. Unlock secure storage and retry.");
    const phone = savedPhoneSchema.parse(JSON.parse(value));
    if (phone.pairing.roomId !== id) throw new Error("Saved pairing identity does not match its index");
    return phone;
  }));
}
export function savePhone(phone: SavedPhone): Promise<void> {
  return serialize(async () => {
    savedPhoneSchema.parse(phone);
    const current = await ids();
    const next = indexSchema.parse([...new Set([...current, phone.pairing.roomId])]);
    await SecureStore.setItemAsync(key(phone.pairing.roomId), JSON.stringify(phone), options);
    await SecureStore.setItemAsync(INDEX, JSON.stringify(next), options);
  });
}
export function removePhone(roomId: string): Promise<void> {
  return serialize(async () => {
    const current = await ids();
    await SecureStore.setItemAsync(INDEX, JSON.stringify(current.filter((id) => id !== roomId)), options);
    await SecureStore.deleteItemAsync(key(roomId), options);
  });
}
function draftKey(roomId: string, sessionId: string): string {
  return `agentrc.draft.${tokenSchema.parse(roomId)}.${z.string().uuid().parse(sessionId)}`;
}
export async function loadDraft(roomId: string, sessionId: string): Promise<string> {
  const value = await SecureStore.getItemAsync(draftKey(roomId, sessionId), options);
  return value === null ? "" : z.string().max(MAX_TEXT).parse(value);
}
export function saveDraft(roomId: string, sessionId: string, value: string): Promise<void> {
  return serialize(async () => {
    z.string().max(MAX_TEXT).parse(value);
    if (value) await SecureStore.setItemAsync(draftKey(roomId, sessionId), value, options);
    else await SecureStore.deleteItemAsync(draftKey(roomId, sessionId), options);
  });
}
