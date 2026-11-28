import { appendFileSync, closeSync, fstatSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gone } from "../home.repository.ts";
import type { Session } from "../session/session.model.ts";
import type { Feedback } from "./feedback.model.ts";

export function appendFeedback(ch: Session, fb: Feedback) {
  for (;;) {
    mkdirSync(ch.dir, { recursive: true });
    try {
      appendFileSync(ch.feedback, JSON.stringify(fb) + "\n");
      return;
    } catch (e) {
      if (!gone(e)) throw e;
    }
  }
}

// The cursor file is what a pairtty from before claims/ left (formal/decisions/0001).
function taken(ch: Session): number {
  let starts: number[] = [];
  try {
    starts = readdirSync(ch.claims)
      .filter((f) => /^\d+$/.test(f))
      .map(Number);
  } catch {}
  const path = starts.length ? join(ch.claims, String(Math.max(...starts))) : ch.cursor;
  try {
    return Number(readFileSync(path, "utf8")) || 0;
  } catch {
    return 0;
  }
}

const warnedLines = new Set<string>();

function parseFeedback(ch: Session, line: string, warn: boolean): Feedback[] {
  try {
    const item = JSON.parse(line);
    if (typeof item?.kind === "string") return [item as Feedback];
  } catch {}
  if (warn && !warnedLines.has(line)) console.error(`pairtty: skipping a malformed line in ${ch.feedback}: ${line.slice(0, 80)}`);
  warnedLines.add(line);
  return [];
}

function readNewFeedback(ch: Session, warn = true): { items: Feedback[]; from: number; next: number; restart: boolean } | null {
  let fd: number;
  try {
    fd = openSync(ch.feedback, "r");
  } catch (e) {
    if (gone(e)) return null;
    throw e;
  }
  let buf: Buffer, from: number, restart: boolean;
  try {
    // The claim is read before the size: a claim another consumer makes in between ends past a size read first (formal/decisions/0008).
    const last = taken(ch);
    const size = fstatSync(fd).size;
    // A log shorter than what was handed out was removed by a pairtty older than claims/, such as an MCP server still running from before an update (docs/adr/0034).
    restart = last > size;
    from = restart ? 0 : last;
    if (from >= size) return null;
    buf = Buffer.alloc(size - from);
    readSync(fd, buf, 0, buf.length, from);
  } finally {
    closeSync(fd);
  }
  const end = buf.lastIndexOf(0x0a);
  if (end < 0) return null;
  const items = buf
    .subarray(0, end)
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => parseFeedback(ch, l, warn));
  return { items, from, next: from + end + 1, restart };
}

// Claims are made with link(2), which fails when another consumer already claimed from there (formal/decisions/0001).
export function takeFeedback(ch: Session, consume = true): Feedback[] {
  return consume ? claimFeedback(ch, true) : (readNewFeedback(ch)?.items ?? []);
}

export function claimFeedback(ch: Session, warn: boolean): Feedback[] {
  for (;;) {
    const seen = readNewFeedback(ch, warn);
    if (!seen) return [];
    if (seen.restart) for (const stale of [ch.claims, ch.cursor]) rmSync(stale, { recursive: true, force: true });
    mkdirSync(ch.claims, { recursive: true });
    const tmp = join(ch.dir, `claim.${process.pid}.${Date.now()}.tmp`);
    try {
      writeFileSync(tmp, String(seen.next));
      linkSync(tmp, join(ch.claims, String(seen.from)));
      return seen.items;
    } catch (e) {
      // EEXIST: another consumer claimed from here first. ENOENT: a prune removed claims/ or the tmp (formal/decisions/0003).
      if ((e as NodeJS.ErrnoException).code !== "EEXIST" && !gone(e)) throw e;
    } finally {
      rmSync(tmp, { force: true });
    }
  }
}

export const peekFeedbackQuietly = (ch: Session) => readNewFeedback(ch, false)?.items ?? [];

export async function waitFeedback(ch: Session, timeoutMs: number, opts: { consume?: boolean; signal?: AbortSignal } = {}): Promise<Feedback[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (opts.signal?.aborted) return [];
    const seen = takeFeedback(ch, false);
    if (seen.length && opts.consume === false) return seen;
    if (seen.length && opts.signal) {
      // A cancel may already be waiting to be read, and an item taken for a cancelled call is lost (formal/decisions/0009).
      await Bun.sleep(1);
      if (opts.signal.aborted) return [];
    }
    const got = seen.length ? takeFeedback(ch) : [];
    if (got.length || Date.now() >= deadline) return got;
    await Bun.sleep(Math.min(100, Math.max(0, deadline - Date.now())));
  }
}
