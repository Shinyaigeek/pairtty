import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, root } from "./home.repository.ts";
import type { Session } from "./session/session.model.ts";

const viewersDir = () => join(root(), "viewers");
// A reader removes a dead pid's file by name. The token keeps a new viewer that got the same pid from writing that name (formal/decisions/0005).
const viewerToken = Math.random().toString(36).slice(2, 10);
const ownViewerFile = () => join(viewersDir(), `${process.pid}-${viewerToken}.json`);

export function claimViewer(ch: Session) {
  mkdirSync(viewersDir(), { recursive: true });
  atomicWrite(ownViewerFile(), JSON.stringify({ pid: process.pid, session: ch.name }));
}

export function releaseViewer() {
  rmSync(ownViewerFile(), { force: true });
}

// EPERM means the process exists but belongs to another user.
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function liveViewers(dropDead = true): { pid: number; session: string }[] {
  let files: string[];
  try {
    files = readdirSync(viewersDir()).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  return files.flatMap((f) => {
    const path = join(viewersDir(), f);
    let v: unknown;
    try {
      v = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      return [];
    }
    if (typeof v !== "object" || v === null || !("pid" in v) || !("session" in v)) return [];
    const { pid, session } = v;
    if (typeof pid !== "number" || typeof session !== "string") return [];
    if (pidAlive(pid)) return [{ pid, session }];
    if (dropDead) rmSync(path, { force: true });
    return [];
  });
}
