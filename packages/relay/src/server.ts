import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { joinSchema, MAX_FRAME_BYTES, relayFrameSchema, tokenHash } from "@agent-rc/core";

type Room = {
  hostHash: string; phoneHash: string;
  host?: WebSocket; phone?: WebSocket;
  pushToken?: string; lastSeen: number; lastPush: Partial<Record<"input" | "complete" | "failure", number>>;
};
export type Push = (token: string, roomId: string, kind: "input" | "complete" | "failure", signal: AbortSignal) => Promise<void>;
const send = (socket: WebSocket | undefined, value: unknown) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
};
const matches = (left: string, right: string) =>
  timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));

export function createRelay(options: { maxRooms?: number; push?: Push } = {}) {
  const lifecycle = new AbortController();
  const rooms = new Map<string, Room>();
  const counts = new Map<string, number>();
  const registrations = new Map<string, { since: number; count: number }>();
  const alive = new WeakSet<WebSocket>();
  const server = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (request.url === "/healthz" && request.method === "GET") {
      response.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}');
    } else {
      response.writeHead(404, { "Content-Type": "application/json" })
        .end('{"error":{"code":"NOT_FOUND","message":"Unknown endpoint"}}');
    }
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES, perMessageDeflate: false });
  server.on("upgrade", (request, socket, head) => {
    const address = request.socket.remoteAddress ?? "unknown";
    // Native clients can send Origin. Authentication is a first-frame capability, never cookies.
    if (request.url !== "/relay" ||
        sockets.clients.size >= 128 || (counts.get(address) ?? 0) >= 50) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (client) => sockets.emit("connection", client, request));
  });
  sockets.on("connection", (socket, request) => {
    const address = request.socket.remoteAddress ?? "unknown";
    counts.set(address, (counts.get(address) ?? 0) + 1);
    alive.add(socket);
    socket.on("pong", () => alive.add(socket));
    let membership: { roomId: string; role: "host" | "phone"; room: Room } | undefined;
    let windowStart = Date.now();
    let frames = 0;
    let bytes = 0;
    const timeout = setTimeout(() => socket.close(1008, "Join required"), 5000);
    socket.on("error", () => console.error("Relay client transport error"));
    socket.on("close", () => {
      clearTimeout(timeout);
      const count = (counts.get(address) ?? 1) - 1;
      if (count) counts.set(address, count); else counts.delete(address);
      if (!membership || membership.room[membership.role] !== socket) return;
      delete membership.room[membership.role];
      send(membership.room[membership.role === "host" ? "phone" : "host"],
        { type: "peer", role: membership.role, online: false });
    });
    socket.on("message", (data, binary) => {
      const fail = (code: string, message: string, close = false) => {
        send(socket, { type: "error", code, message });
        if (close) socket.close(1008, code);
      };
      if (binary) { fail("INVALID_FRAME", "Text JSON frames required", true); return; }
      const raw = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);
      if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); frames = 0; bytes = 0; }
      frames += 1;
      bytes += raw.length;
      if (frames > (membership?.role === "host" ? 128 : 40) || bytes > (membership?.role === "host" ? 8_000_000 : 4_000_000)) {
        fail("RATE_LIMIT", "Connection rate limit exceeded", true); return;
      }
      let input: unknown;
      try { input = JSON.parse(raw.toString()); }
      catch { fail("INVALID_JSON", "Malformed JSON", true); return; }
      if (!membership) {
        const parsed = joinSchema.safeParse(input);
        if (!parsed.success) { fail("INVALID_JOIN", "Invalid join message", true); return; }
        const join = parsed.data;
        let room = rooms.get(join.roomId);
        if (!room) {
          if (join.role !== "host") { fail("HOST_OFFLINE", "Host has not connected", true); return; }
          if (rooms.size >= (options.maxRooms ?? 256)) { fail("CAPACITY", "Relay is at capacity", true); return; }
          const registration = registrations.get(address);
          if (registration && Date.now() - registration.since < 3_600_000 && registration.count >= 10) {
            fail("RATE_LIMIT", "Host registration limit reached; retry later", true); return;
          }
          if (!registration && registrations.size >= 10_000) { fail("CAPACITY", "Registration is temporarily at capacity", true); return; }
          registrations.set(address, registration && Date.now() - registration.since < 3_600_000
            ? { ...registration, count: registration.count + 1 } : { since: Date.now(), count: 1 });
          room = { hostHash: tokenHash(join.token), phoneHash: join.phoneTokenHash, lastSeen: Date.now(), lastPush: {} };
          rooms.set(join.roomId, room);
        }
        if (!matches(tokenHash(join.token), join.role === "host" ? room.hostHash : room.phoneHash)) {
          fail("UNAUTHORIZED", "Invalid connection credential", true); return;
        }
        if (join.role === "host" && !matches(join.phoneTokenHash, room.phoneHash)) {
          fail("UNAUTHORIZED", "Pair registration does not match", true); return;
        }
        // An authenticated reconnect replaces only that endpoint, never its peer.
        room[join.role]?.close(4001, "Endpoint reconnected");
        room[join.role] = socket;
        room.lastSeen = Date.now();
        membership = { role: join.role, roomId: join.roomId, room };
        clearTimeout(timeout);
        send(socket, { type: "joined" });
        send(room[join.role === "host" ? "phone" : "host"], { type: "peer", role: join.role, online: true });
        return;
      }
      const parsed = relayFrameSchema.safeParse(input);
      if (!parsed.success) { fail("INVALID_FRAME", "Invalid relay frame", true); return; }
      const frame = parsed.data;
      const { room, role, roomId } = membership;
      if (room[role] !== socket) { socket.close(4001, "Replaced connection"); return; }
      room.lastSeen = Date.now();
      if (frame.type === "box") {
        const peer = room[role === "host" ? "phone" : "host"];
        if (peer?.readyState !== WebSocket.OPEN) { fail("PEER_OFFLINE", "The other endpoint is offline"); return; }
        if (peer.bufferedAmount > MAX_FRAME_BYTES) { peer.close(1013, "Receiver is too slow"); return; }
        send(peer, frame);
      } else if (frame.type === "push") {
        if (role !== "phone") { fail("FORBIDDEN", "Only the phone can configure push"); return; }
        if (frame.token && !options.push) { fail("PUSH_UNAVAILABLE", "Push delivery is not configured"); return; }
        if (frame.token) room.pushToken = frame.token; else delete room.pushToken;
        send(socket, { type: "pushConfigured", enabled: Boolean(frame.token) });
      } else if (frame.type === "notify") {
        if (role !== "host") { fail("FORBIDDEN", "Only the host can notify"); return; }
        if (room.pushToken && options.push && Date.now() - (room.lastPush[frame.kind] ?? 0) >= 5000) {
          room.lastPush[frame.kind] = Date.now();
          options.push(room.pushToken, roomId, frame.kind, lifecycle.signal).catch((error: unknown) => {
            if (lifecycle.signal.aborted) return;
            console.error(error instanceof Error ? error.message : "Push provider rejected delivery");
            send(room.host, { type: "error", code: "PUSH_FAILED", message: "Notification delivery failed; check the relay's Expo/FCM credentials" });
            send(room.phone, { type: "error", code: "PUSH_FAILED", message: "Notification delivery failed" });
          });
        }
      } else {
        if (role !== "host") { fail("FORBIDDEN", "Revoke through the encrypted host control"); return; }
        rooms.delete(roomId);
        room.phone?.close(4003, "Pair revoked");
        room.host?.close(4003, "Pair revoked");
      }
    });
  });
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.has(socket)) { socket.terminate(); continue; }
      alive.delete(socket);
      socket.ping();
    }
    for (const [id, room] of rooms) {
      if (!room.host && !room.phone && Date.now() - room.lastSeen > 86_400_000) rooms.delete(id);
    }
    for (const [address, value] of registrations) if (Date.now() - value.since >= 3_600_000) registrations.delete(address);
  }, 30_000);
  heartbeat.unref();
  return {
    server,
    close: async () => {
      lifecycle.abort();
      clearInterval(heartbeat);
      for (const socket of sockets.clients) socket.terminate();
      await new Promise<void>((resolve, reject) => sockets.close((error) => error ? reject(error) : resolve()));
      if (server.listening) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}
