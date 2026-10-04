import { z } from "zod";
import { ACTIVITY_CHANNEL, activityText } from "@agent-rc/core";
import type { Push } from "./server";

export function expoPush(env: Record<string, string | undefined> = process.env, request: typeof fetch = fetch): Push | undefined {
  if (env.DISABLE_PUSH === "1") return;
  return async (to, roomId, kind, signal) => {
    const response = await request("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json",
        ...(env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}) },
      body: JSON.stringify({
        to, ...activityText(kind), data: { roomId, kind, source: "relay" },
        sound: "default", priority: "high", channelId: ACTIVITY_CHANNEL, ttl: 3600,
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    if (!response.ok) throw new Error(`Push provider HTTP ${response.status}`);
    const result = z.object({ data: z.object({
      status: z.enum(["ok", "error"]), id: z.string().optional(),
      details: z.object({ error: z.string() }).optional(),
    }) }).parse(await response.json());
    if (result.data.status !== "ok" || !result.data.id) {
      throw new Error(`Push provider did not accept the notification (${result.data.details?.error ?? "unknown reason"})`);
    }
  };
}
