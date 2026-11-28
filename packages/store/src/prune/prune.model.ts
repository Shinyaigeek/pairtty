import type { DocId } from "../doc/doc.model.ts";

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

export const PRUNE_EVERY_MS = UNITS.d;
