import { renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const root = () => process.env.PAIRTTY_HOME || join(homedir(), ".pairtty");

// `pairtty prune` may remove an idle session's files and directories between two syscalls of a writer that just started on it.
export const gone = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

export function atomicWrite(path: string, data: string) {
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}
