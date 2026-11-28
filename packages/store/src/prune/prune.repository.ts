import { lstatSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DocId } from "../doc/doc.model.ts";
import { peekFeedbackQuietly } from "../feedback/feedback.repository.ts";
import { root } from "../home.repository.ts";
import { isMeta, type Session } from "../session/session.model.ts";
import { session } from "../session/session.repository.ts";
import { lastActivity, PRUNE_EVERY_MS, type Removal, type SessionListing } from "./prune.model.ts";

const mtime = (path: string) => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
};

const kind = (path: string) => {
  try {
    const s = lstatSync(path);
    return s.isDirectory() ? "dir" : s.isFile() ? "file" : "other";
  } catch {
    return null;
  }
};

function writtenByPairtty(ch: Session): boolean {
  if (kind(ch.dir) !== "dir" || kind(ch.meta) !== "file" || ![null, "dir"].includes(kind(ch.docs))) return false;
  try {
    return isMeta(JSON.parse(readFileSync(ch.meta, "utf8")));
  } catch {
    return false;
  }
}

function listing(ch: Session): SessionListing | null {
  if (!writtenByPairtty(ch)) return null;
  let files: string[] = [];
  try {
    files = readdirSync(ch.docs).filter((f) => f.endsWith(".json"));
  } catch {}
  const docs = files.flatMap((f) => {
    const t = mtime(join(ch.docs, f));
    return t === null ? [] : [{ id: f.slice(0, -5) as DocId, mtimeMs: t }];
  });
  const times = [mtime(ch.feedback), mtime(ch.meta)].filter((t) => t !== null);
  let unreadFeedbackDocs: DocId[];
  try {
    unreadFeedbackDocs = [...new Set(peekFeedbackQuietly(ch).map((f) => f.docId))];
  } catch {
    return null;
  }
  return { name: ch.name, docs, feedbackOrMetaMs: times.length ? Math.max(...times) : null, unreadFeedbackDocs };
}

export function listSessionsWithFiles(): SessionListing[] {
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

// An agent can draw in an idle session while the listing runs, so the session is listed again just before its files go (formal/decisions/0003).
export function removeOwnFiles(r: Removal, cutoff: number): boolean {
  const ch = session(r.session);
  const current = listing(ch);
  if (!current || (r.whole && lastActivity(current) >= cutoff)) return false;
  for (const id of r.docs) rmSync(join(ch.docs, `${id}.json`), { force: true });
  if (!r.whole) return true;
  const launchMarkerFromBeforeLaunchesDir = join(ch.dir, "viewer-launch");
  for (const f of [ch.feedback, ch.cursor, `${ch.cursor}.lock`, ch.meta, launchMarkerFromBeforeLaunchesDir]) rmSync(f, { force: true });
  for (const d of [ch.claims, ch.launches]) rmSync(d, { recursive: true, force: true });
  for (const dir of [ch.docs, ch.dir])
    try {
      for (const f of readdirSync(dir)) if (/\.\d+\.\d+\.tmp$/.test(f)) rmSync(join(dir, f), { force: true });
      rmdirSync(dir);
    } catch {}
  return true;
}

// Written before the prune starts, so later shows skip it. Two shows in the same instant can both claim it (formal/decisions/0006).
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
