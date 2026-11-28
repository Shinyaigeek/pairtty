import { liveViewers, pidAlive } from "../viewers.repository.ts";
import { planPrune, type Removal } from "./prune.model.ts";
import { listSessionsWithFiles, removeOwnFiles } from "./prune.repository.ts";

export function prune(opts: { olderThanMs: number; callerSession: string; dryRun?: boolean }): Removal[] {
  const now = Date.now();
  const plan = planPrune(listSessionsWithFiles(), {
    now,
    olderThanMs: opts.olderThanMs,
    callerSession: opts.callerSession,
    viewedSessions: new Set(liveViewers(!opts.dryRun).map((v) => v.session)),
    alive: pidAlive,
  });
  if (opts.dryRun) return plan;
  return plan.filter((r) => {
    try {
      return removeOwnFiles(r, now - opts.olderThanMs);
    } catch (e) {
      console.error(`pairtty: could not prune session ${r.session}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
      return false;
    }
  });
}
