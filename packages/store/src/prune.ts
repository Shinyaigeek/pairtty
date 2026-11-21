import { readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { liveViewers, root, session, takeFeedback, type Session } from "./store.ts";
import type { DocId } from "./types.ts";

/** What prune needs to know about one session directory. */
export type SessionListing = {
  name: string;
  docs: { id: DocId; mtimeMs: number }[];
  /** The newer mtime of `feedback.jsonl` and `meta.json`, or null when neither exists. */
  touchedMs: number | null;
  /** The docs that feedback past the cursor refers to. Empty when all feedback is consumed. */
  pending: DocId[];
};

export type PruneContext = {
  now: number;
  olderThanMs: number;
  /** The session of the command that prunes. Its unconsumed feedback is someone's next read. */
  current: string;
  /** Sessions a running viewer shows. */
  shown: ReadonlySet<string>;
  alive: (pid: number) => boolean;
};

/** `docs: "all"` removes the whole session. */
export type Removal = { session: string; docs: "all" | DocId[] };

/** A session's last activity is its newest doc, feedback or meta.json. */
export const lastActivity = (s: SessionListing) => Math.max(s.touchedMs ?? -Infinity, ...s.docs.map((d) => d.mtimeMs));

/**
 * Which sessions and docs to remove. A session idle for longer than `olderThanMs` goes whole, unless a viewer shows it,
 * it is named after a Claude Code process that still runs, or it is the current session with unconsumed feedback.
 * Every other session not shown in a viewer loses the docs older than that which no unconsumed feedback refers to.
 */
export function planPrune(sessions: SessionListing[], ctx: PruneContext): Removal[] {
  const cutoff = ctx.now - ctx.olderThanMs;
  return sessions.flatMap((s): Removal[] => {
    if (ctx.shown.has(s.name)) return [];
    const pid = /^claude-(\d+)$/.exec(s.name)?.[1];
    const held = (pid !== undefined && ctx.alive(Number(pid))) || (s.name === ctx.current && s.pending.length > 0);
    if (!held && lastActivity(s) < cutoff) return [{ session: s.name, docs: "all" }];
    const old = s.docs.filter((d) => d.mtimeMs < cutoff && !s.pending.includes(d.id)).map((d) => d.id);
    return old.length ? [{ session: s.name, docs: old }] : [];
  });
}

const UNITS = { d: 86_400_000, h: 3_600_000, m: 60_000 } as const;

/** `30m`, `12h` or `7d` in milliseconds, or null. */
export function parseDuration(text: string): number | null {
  const m = /^(\d+)([mhd])$/.exec(text);
  return m && Number(m[1]) > 0 ? Number(m[1]) * UNITS[m[2] as keyof typeof UNITS] : null;
}

/** The inverse of parseDuration, in the largest unit that divides `ms`. */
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

function listing(ch: Session): SessionListing | null {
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
  const pending = [...new Set(takeFeedback(ch, false).map((f) => f.docId))];
  return { name: ch.name, docs, touchedMs: times.length ? Math.max(...times) : null, pending };
}

/** Every directory under the pairtty home that holds a doc, feedback or meta.json. */
function listAll(): SessionListing[] {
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

/** Removes only the files pairtty writes, so a PAIRTTY_HOME that holds anything else keeps it. */
function remove(r: Removal, docs: DocId[]) {
  const ch = session(r.session);
  for (const id of docs) rmSync(join(ch.docs, `${id}.json`), { force: true });
  if (r.docs !== "all") return;
  for (const f of [ch.feedback, ch.cursor, ch.meta]) rmSync(f, { force: true });
  for (const dir of [ch.docs, ch.dir])
    try {
      rmdirSync(dir);
    } catch {}
}

export type Pruned = { session: string; docs: DocId[]; whole: boolean };

/** Find what is idle for longer than `olderThanMs` and remove it, unless `dryRun`. */
export function prune(opts: { olderThanMs: number; current: string; dryRun?: boolean }): Pruned[] {
  const sessions = listAll();
  const plan = planPrune(sessions, {
    now: Date.now(),
    olderThanMs: opts.olderThanMs,
    current: opts.current,
    shown: new Set(liveViewers().map((v) => v.session)),
    alive,
  });
  return plan.map((r) => {
    const docs = r.docs === "all" ? sessions.find((s) => s.name === r.session)!.docs.map((d) => d.id) : r.docs;
    if (!opts.dryRun) remove(r, docs);
    return { session: r.session, docs, whole: r.docs === "all" };
  });
}

const PRUNE_EVERY_MS = UNITS.d;

/**
 * Whether the automatic prune is due, about once a day across all processes. The marker is written before the prune
 * runs, so later callers skip it while it runs. One `stat` when it is not due.
 */
export function claimDailyPrune(): boolean {
  const marker = join(root(), "last-prune");
  const last = mtime(marker);
  if (last !== null && Date.now() - last < PRUNE_EVERY_MS) return false;
  try {
    writeFileSync(marker, "");
  } catch {
    return false;
  }
  return true;
}
