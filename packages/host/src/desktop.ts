import { isAbsolute } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { z } from "zod";
import { harnessSchema } from "@agent-rc/core";

export const desktopCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("start"), id: z.string().uuid(), harness: harnessSchema,
    cwd: z.string().min(1).max(4096).refine(isAbsolute, "Choose an absolute project directory") }),
  z.strictObject({ type: z.literal("stop"), id: z.string().uuid(), sessionId: z.string().uuid() }),
  z.strictObject({ type: z.literal("shutdown"), id: z.string().uuid() }),
]);
export type DesktopCommand = z.infer<typeof desktopCommandSchema>;

// Private stdio only. No shell execution, HTTP listener, or credentials on disk.
export class DesktopInput {
  private buffer = "";
  private decoder = new StringDecoder("utf8");
  private failed = false;
  constructor(private command: (value: DesktopCommand) => void, private fail: (message: string) => void) {}
  push(chunk: Buffer): void {
    if (this.failed) return;
    this.buffer += this.decoder.write(chunk);
    while (true) {
      const newline = this.buffer.indexOf("\n");
      const length = newline < 0 ? this.buffer.length : newline;
      if (Buffer.byteLength(this.buffer.slice(0, length)) > 8192) {
        this.failed = true; this.fail("Desktop request exceeds its size limit"); return;
      }
      if (newline < 0) return;
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      try { this.command(desktopCommandSchema.parse(JSON.parse(line))); }
      catch {
        this.failed = true; this.fail("Invalid desktop request; restart the companion"); return;
      }
    }
  }
}
