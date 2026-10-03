import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { z } from "zod";

const recordSchema = z.record(z.string(), z.unknown());
type RecordMessage = z.infer<typeof recordSchema>;
type Waiting = { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };

export class LineRpc {
  readonly process: ChildProcessWithoutNullStreams;
  private next = 0;
  private waiting = new Map<string, Waiting>();
  private closing = false;
  private buffer = "";
  get connected(): boolean {
    return !this.closing && this.process.stdin.writable && this.process.exitCode === null && this.process.signalCode === null;
  }
  constructor(
    command: string, args: string[], cwd: string,
    private message: (message: RecordMessage) => void,
    private exited: (reason: string) => void,
    private diagnostic: (line: string) => void,
    private jsonrpc = true,
  ) {
    this.process = spawn(command, args, { cwd, detached: true, stdio: "pipe" });
    const decoder = new StringDecoder("utf8");
    this.process.stdout.on("data", (chunk: Buffer) => {
      this.buffer += decoder.write(chunk);
      if (Buffer.byteLength(this.buffer) > 2_000_000) {
        this.fail(new Error("Harness protocol buffer exceeded its limit"));
        this.stop();
        return;
      }
      let end: number;
      while ((end = this.buffer.indexOf("\n")) >= 0) {
        const line = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 1);
        if (!line.trim()) continue;
        try { this.received(recordSchema.parse(JSON.parse(line))); }
        catch (error) {
          this.fail(error instanceof Error ? error : new Error("Invalid harness protocol message"));
          this.stop();
          return;
        }
      }
    });
    this.process.stderr.on("data", (chunk: Buffer) => this.diagnostic(chunk.toString("utf8").slice(0, 2000)));
    this.process.on("error", (error) => this.fail(error));
    this.process.on("exit", (code, signal) => {
      const reason = this.closing ? "Companion stopped this managed session" : `Harness exited (${code ?? signal})`;
      this.fail(new Error(reason));
    });
  }
  private fail(error: Error): void {
    for (const pending of this.waiting.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.waiting.clear();
    this.exited(error.message);
  }
  private received(message: RecordMessage): void {
    if (message.type === "control_response") {
      const response = z.object({
        request_id: z.string(), subtype: z.string(), response: z.unknown().optional(), error: z.string().optional(),
      }).parse(message.response);
      this.finish(response.request_id, response.subtype === "error" ? new Error(response.error ?? "Control failed") : undefined, response.response);
    } else if (message.id !== undefined && message.method === undefined) {
      const error = message.error === undefined ? undefined :
        z.object({ message: z.string() }).parse(message.error);
      this.finish(String(message.id), error ? new Error(error.message) : undefined, message.result);
    } else {
      this.message(message);
    }
  }
  private finish(id: string, error: Error | undefined, result: unknown): void {
    const pending = this.waiting.get(id);
    if (!pending) return; // Late replies to explicitly timed-out requests cannot apply new work.
    this.waiting.delete(id);
    clearTimeout(pending.timer);
    if (error) pending.reject(error); else pending.resolve(result);
  }
  send(value: unknown): void {
    const data = JSON.stringify(value) + "\n";
    if (this.closing || !this.process.stdin.writable) throw new Error("Harness is not connected");
    if (Buffer.byteLength(data) > 2_000_000 || this.process.stdin.writableLength > 2_000_000) {
      throw new Error("Harness input is backpressured");
    }
    this.process.stdin.write(data, (error) => { if (error) this.fail(error); });
  }
  request(method: string, params: unknown, timeout = 30_000): Promise<unknown> {
    const id = String(++this.next);
    return this.wait(id, { ...(this.jsonrpc ? { jsonrpc: "2.0" } : {}), id, method, params }, timeout);
  }
  control(subtype: string, fields: Record<string, unknown> = {}): Promise<unknown> {
    const id = `control-${++this.next}`;
    return this.wait(id, { type: "control_request", request_id: id, request: { subtype, ...fields } }, 30_000);
  }
  private wait(id: string, message: unknown, timeout: number): Promise<unknown> {
    if (this.waiting.size >= 64) return Promise.reject(new Error("Too many pending harness requests"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error("Harness response timed out; the operation may still be running"));
      }, timeout);
      this.waiting.set(id, { resolve, reject, timer });
      try { this.send(message); }
      catch (error) {
        clearTimeout(timer); this.waiting.delete(id);
        reject(error);
      }
    });
  }
  stop(): void {
    if (this.closing) return;
    this.closing = true;
    if (!this.process.pid || this.process.exitCode !== null || this.process.signalCode !== null) return;
    const kill = (signal: NodeJS.Signals) => {
      try { process.kill(-this.process.pid!, signal); }
      catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) this.fail(new Error("Could not stop the harness process")); }
    };
    kill("SIGTERM");
    const force = setTimeout(() => { if (this.process.exitCode === null && this.process.signalCode === null) kill("SIGKILL"); }, 5000);
    force.unref();
    this.process.once("exit", () => clearTimeout(force));
  }
}
