import { readdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { liveViewers, root, session, takeFeedback, type Session } from "./store.ts";
import type { DocId } from "./types.ts";

export type SessionListing = {
  name: string;
  docs: { id: DocId; mtimeMs: number }[];
  feedbackOrMetaMs: number | null;
  unreadFeedbackDocs: DocId[];
};

export type PruneContext = {
  now: number;
  olderThanMs: number;
  callerSession: string;
  viewedSessions: ReadonlySet<string>;
  alive: (pid: number) => boolean;
};

export type Removal = { session: string; whole: boolean; docs: DocId[] };

export const lastActivity = (s: SessionListing) => Math.max(s.feedbackOrMetaMs ?? -Infinity, ...s.docs.map((d) => d.mtimeMs));

export function planPrune(sessions: SessionListing[], ctx: PruneContext): Removal[] {
  const cutoff = ctx.now - ctx.olderThanMs;
  return sessions.flatMap((s): Removal[] => {
    if (ctx.viewedSessions.has(s.name)) return [];
    const claudePid = /^claude-(\d+)$/.exec(s.name)?.[1];
    const claudeStillRuns = claudePid !== undefined && ctx.alive(Number(claudePid));
    const callerHasUnreadFeedback = s.name === ctx.callerSession && s.unreadFeedbackDocs.length > 0;
    if (!claudeStillRuns && !callerHasUnreadFeedback && lastActivity(s) < cutoff) return [{ session: s.name, whole: true, docs: s.docs.map((d) => d.id) }];
    const old = s.docs.filter((d) => d.mtimeMs < cutoff && !s.unreadFeedbackDocs.includes(d.id)).map((d) => d.id);
    return old.length ? [{ session: s.name, whole: false, docs: old }] : [];
  });
}

const UNITS = { d: 86_400_000, h: 3_600_000, m: 60_000 } as const;

export function parseDuration(text: string): number | null {
  const m = /^(\d+)([mhd])$/.exec(text);
  return m && Number(m[1]) > 0 ? Number(m[1]) * UNITS[m[2] as keyof typeof UNITS] : null;
}

export function formatDuration(ms: number): string {
  const [unit, size] = Object.entries(UNITS).find(([, size]) => ms % size === 0)!;
  return `${ms / size}${unit}`;
}

export const DEFAULT_OLDER_THAN_MS = 7 * UNITS.d;

const mtime = (path: string) => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
};

function writtenByPairtty(meta: string): boolean {
  try {
    return typeof JSON.parse(readFileSync(meta, "utf8")).cwd === "string";
  } catch {
    return false;
  }
}

function listing(ch: Session): SessionListing | null {
  if (!writtenByPairtty(ch.meta)) return null;
  let files: string[] = [];
  try {
    files = readdirSync(ch.docs).filter((f) => f.endsWith(".json"));
  } catch {}
  const docs = files.flatMap((f) => {
    const t = mtime(join(ch.docs, f));
    return t === null ? [] : [{ id: f.slice(0, -5) as DocId, mtimeMs: t }];
  });
  const times = [mtime(ch.feedback), mtime(ch.meta)].filter((t) => t !== null);
  if (!docs.length && !times.length) return null;
  let unreadFeedbackDocs: DocId[];
  try {
    unreadFeedbackDocs = [...new Set(takeFeedback(ch, false).map((f) => f.docId))];
  } catch {
    return null;
  }
  return { name: ch.name, docs, feedbackOrMetaMs: times.length ? Math.max(...times) : null, unreadFeedbackDocs };
}

function listSessionsWithFiles(): SessionListing[] {
  let names: string[];
  try {
    names = readdirSync(root(), { withFileTypes: true }).flatMap((d) => (d.isDirectory() && d.name !== "viewers" ? [d.name] : []));
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    let ch: Session;
    try {
      ch = session(name);
    } catch {
      return [];
    }
    return listing(ch) ?? [];
  });
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function removeOwnFiles(r: Removal) {
  const ch = session(r.session);
  for (const id of r.docs) rmSync(join(ch.docs, `${id}.json`), { force: true });
  if (!r.whole) return;
  for (const f of [ch.feedback, ch.cursor, `${ch.cursor}.lock`, ch.meta]) rmSync(f, { force: true });
  for (const dir of [ch.docs, ch.dir])
    try {
      for (const f of readdirSync(dir)) if (/\.\d+\.\d+\.tmp$/.test(f)) rmSync(join(dir, f), { force: true });
      rmdirSync(dir);
    } catch {}
}

function activeSince(name: string, cutoff: number): boolean {
  const s = listing(session(name));
  return s !== null && lastActivity(s) >= cutoff;
}

export function prune(opts: { olderThanMs: number; callerSession: string; dryRun?: boolean }): Removal[] {
  const now = Date.now();
  const plan = planPrune(listSessionsWithFiles(), {
    now,
    olderThanMs: opts.olderThanMs,
    callerSession: opts.callerSession,
    viewedSessions: new Set(liveViewers().map((v) => v.session)),
    alive,
  });
  if (opts.dryRun) return plan;
  // An agent can draw in an idle session while the listing runs; looking again just before removing it narrows that race.
  return plan.filter((r) => {
    if (r.whole && activeSince(r.session, now - opts.olderThanMs)) return false;
    try {
      removeOwnFiles(r);
      return true;
    } catch (e) {
      console.error(`pairtty: could not prune session ${r.session}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
      return false;
    }
  });
}

const PRUNE_EVERY_MS = UNITS.d;

/** The marker is written before the prune starts, so later shows skip it. Two shows in the same instant can both claim it. */
export function claimDailyPrune(): boolean {
  const marker = join(root(), "last-prune");
  const last = mtime(marker);
  if (last !== null && Math.abs(Date.now() - last) < PRUNE_EVERY_MS) return false;
  try {
    writeFileSync(marker, "");
  } catch {
    return false;
  }
  return true;
}
