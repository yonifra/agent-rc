import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Crypto from "expo-crypto";
import { type Ack, type PhoneState, type SocketFactory, identity, parsePairing, PhoneClient } from "@agent-rc/core";
import { loadPhones, removePhone, savePhone, type SavedPhone } from "./storage";

// getRandomBytes has a weak debugger fallback; getRandomValues must succeed natively.
const secureRandom = (length: number) => Crypto.getRandomValues(new Uint8Array(length));

const nativeSocket: SocketFactory = (url, handlers) => {
  const socket = new WebSocket(url);
  socket.onopen = handlers.open;
  socket.onmessage = (event) => {
    if (typeof event.data !== "string") { handlers.error(); socket.close(); return; }
    handlers.message(event.data);
  };
  socket.onerror = handlers.error;
  socket.onclose = (event) => handlers.close(event.code, event.reason);
  return { send: (data) => socket.send(data), close: () => socket.close() };
};
export type HostView = { phone: SavedPhone; state: PhoneState };
export function useHosts(onAck: (roomId: string, ack: Ack) => void, onState?: (roomId: string, state: PhoneState) => void) {
  const [hosts, setHosts] = useState<Record<string, HostView>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const clients = useRef(new Map<string, PhoneClient>());
  const records = useRef(new Map<string, SavedPhone>());
  const mounted = useRef(true);
  const acknowledgements = useRef(onAck);
  acknowledgements.current = onAck;
  const observer = useRef(onState);
  observer.current = onState;
  function install(phone: SavedPhone): void {
    const roomId = phone.pairing.roomId;
    records.current.set(roomId, phone);
    const client = new PhoneClient(phone.pairing, phone.identity, secureRandom, nativeSocket, (state) => {
      if (!mounted.current) return;
      observer.current?.(roomId, state);
      setHosts((current) => ({ ...current, [roomId]: { phone, state } }));
      if (state.status === "revoked" && !phone.revoked) {
        phone.revoked = true;
        savePhone(phone).catch((failure: Error) => setError(`Could not save revocation: ${failure.message}`));
      }
    }, (ack) => acknowledgements.current(roomId, ack), async () => {
      if (!phone.trusted) { await savePhone({ ...phone, trusted: true }); phone.trusted = true; }
    }, phone.pushToken);
    clients.current.set(roomId, client);
    setHosts((current) => ({ ...current, [roomId]: {
      phone, state: phone.revoked ? { status: "revoked", notifications: false, error: "Host revoked this phone" } : client.state,
    } }));
    if (!phone.revoked && AppState.currentState === "active") client.start();
  }
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    loadPhones().then((phones) => {
      if (!cancelled) for (const phone of phones) install(phone);
    }).catch((failure: Error) => { if (!cancelled) setError(failure.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    const listener = AppState.addEventListener("change", (state) => {
      for (const [id, client] of clients.current) {
        if (records.current.get(id)?.revoked) continue;
        if (state === "active" && !records.current.get(id)?.revoked) client.start();
        else client.stop();
      }
    });
    return () => {
      mounted.current = false;
      cancelled = true;
      listener.remove();
      for (const client of clients.current.values()) client.stop();
      clients.current.clear();
    };
  }, []);
  return {
    hosts, loading, error, setError,
    client: (roomId: string) => clients.current.get(roomId),
    async add(code: string): Promise<string> {
      const pairing = parsePairing(code);
      if (clients.current.has(pairing.roomId)) throw new Error("This host is already paired. Open its existing card or reset pairing on the computer.");
      if (clients.current.size >= 16) throw new Error("Maximum 16 paired hosts reached");
      const phone: SavedPhone = { pairing, identity: identity(secureRandom), trusted: false, revoked: false };
      await savePhone(phone);
      if (mounted.current) install(phone);
      return pairing.roomId;
    },
    async forget(roomId: string): Promise<void> {
      clients.current.get(roomId)?.stop();
      await removePhone(roomId);
      clients.current.delete(roomId); records.current.delete(roomId);
      setHosts((current) => { const next = { ...current }; delete next[roomId]; return next; });
    },
    async push(roomId: string, pushToken?: string): Promise<void> {
      const record = records.current.get(roomId);
      const client = clients.current.get(roomId);
      if (!record || !client) throw new Error("Unknown host");
      client.setPushToken(pushToken);
      if (pushToken) record.pushToken = pushToken; else delete record.pushToken;
      await savePhone(record);
    },
  };
}
