import { mkdir, lstat, open, readFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { type Session, sessionSchema } from "@agent-rc/core";

const historySchema = z.array(sessionSchema).max(32);
function missing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
export async function historyStore(directory: string, profile: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) ||
      (process.getuid && info.uid !== process.getuid())) {
    throw new Error("State directory must be owned by this user, mode 0700, and not a symlink");
  }
  const path = join(directory, `${profile}.history.json`);
  const lock = join(directory, `${profile}.lock`);
  try {
    const previous = z.coerce.number().int().min(1).max(2 ** 31 - 1).parse(await readFile(lock, "utf8"));
    try {
      process.kill(previous, 0);
      throw new Error(`Companion profile is already locked by PID ${previous}`);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
      await unlink(lock);
    }
  } catch (error) { if (!missing(error)) throw error; }
  const handle = await open(lock, "wx", 0o600);
  await handle.writeFile(String(process.pid));
  await handle.close();
  return {
    async load(): Promise<Session[]> {
      try {
        const stat = await lstat(path);
        if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) || stat.size > 20_000_000) throw new Error("Invalid or oversized private history file");
        return historySchema.parse(JSON.parse(await readFile(path, "utf8")));
      } catch (error) { if (missing(error)) return []; throw error; }
    },
    async save(sessions: Session[]): Promise<void> {
      const data = JSON.stringify(historySchema.parse(sessions.map((session) => ({
        ...session, requests: [], activeTurnId: undefined,
      }))));
      if (Buffer.byteLength(data) > 20_000_000) throw new Error("History exceeded its storage limit");
      const temporary = join(directory, `${profile}.${randomUUID()}.tmp`);
      try {
        const file = await open(temporary, "wx", 0o600);
        try { await file.writeFile(data); await file.sync(); } finally { await file.close(); }
        await rename(temporary, path);
      } finally {
        try { await unlink(temporary); } catch (error) { if (!missing(error)) throw error; }
      }
    },
    async unlock(): Promise<void> { await unlink(lock); },
  };
}
