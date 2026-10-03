import { createRelay, type Push } from "./server";
import { z } from "zod";

const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT ?? 8787);
const push: Push = async (to, roomId, kind) => {
  const response = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
    },
    body: JSON.stringify({
      to, title: "Agent RC",
      body: kind === "input" ? "A session needs your attention." :
        kind === "complete" ? "A session finished." : "A session encountered a problem.",
      data: { roomId }, sound: "default", channelId: "agent-activity",
      ttl: 3600,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Push HTTP ${response.status}`);
  const result = z.object({ data: z.object({ status: z.literal("ok"), id: z.string() }) }).safeParse(await response.json());
  if (!result.success) throw new Error("Push provider did not accept the notification");
};
const relay = createRelay({ push: process.env.EXPO_ACCESS_TOKEN && process.env.DISABLE_PUSH !== "1" ? push : undefined });
relay.server.on("error", (error) => { console.error(error.message); process.exitCode = 1; });
relay.server.listen(port, process.env.HOST ?? "127.0.0.1", () => console.log(`Relay listening on port ${port}`));
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => { relay.close().catch((error: Error) => { console.error(error.message); process.exitCode = 1; }); });
}
