import { createRelay } from "./server";
import { expoPush } from "./push";
import { z } from "zod";

const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT ?? 8787);
const relay = createRelay({ push: expoPush() });
relay.server.on("error", (error) => { console.error(error.message); process.exitCode = 1; });
relay.server.listen(port, process.env.HOST ?? "127.0.0.1", () => console.log(`Relay listening on port ${port}`));
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => { relay.close().catch((error: Error) => { console.error(error.message); process.exitCode = 1; }); });
}
