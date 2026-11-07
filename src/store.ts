import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Doc, DocId, Feedback } from "./types.ts";

/** The filesystem is the bus: docs are files, feedback is an append-only JSONL log. */
export type Channel = { name: string; dir: string; docs: string; feedback: string; cursor: string; viewer: string };

export function channel(name = process.env.PAIRTTY_CHANNEL || "default"): Channel {
  if (!/^[\w.-]+$/.test(name)) throw new Error(`invalid channel name "${name}" (letters, digits, . _ - only)`);
  const root = process.env.PAIRTTY_HOME || join(homedir(), ".pairtty");
  const dir = join(root, name);
  return { name, dir, docs: join(dir, "docs"), feedback: join(dir, "feedback.jsonl"), cursor: join(dir, "cursor"), viewer: join(dir, "viewer.pid") };
}

function atomicWrite(path: string, data: string) {
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

let seq = 0;
/** Sortable id: base36 millisecond time, then a per-process counter and random suffix. */
export function newDocId(): DocId {
  const ts = Date.now().toString(36).padStart(9, "0");
  return `${ts}-${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}` as DocId;
}

export function saveDoc(ch: Channel, doc: Doc) {
  mkdirSync(ch.docs, { recursive: true });
  atomicWrite(join(ch.docs, `${doc.id}.json`), JSON.stringify(doc));
}

export function listDocs(ch: Channel): DocId[] {
  if (!existsSync(ch.docs)) return [];
  return readdirSync(ch.docs)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5) as DocId)
    .sort();
}

export function loadDoc(ch: Channel, id: DocId): Doc | null {
  try {
    return JSON.parse(readFileSync(join(ch.docs, `${id}.json`), "utf8")) as Doc;
  } catch {
    return null;
  }
}

export function appendFeedback(ch: Channel, fb: Feedback) {
  mkdirSync(ch.dir, { recursive: true });
  appendFileSync(ch.feedback, JSON.stringify(fb) + "\n");
}

const readCursor = (ch: Channel) => {
  try {
    return Number(readFileSync(ch.cursor, "utf8")) || 0;
  } catch {
    return 0;
  }
};

/** Feedback appended since the consumed cursor. Only complete lines count; `consume` advances the cursor past them. */
export function takeFeedback(ch: Channel, consume = true): Feedback[] {
  if (!existsSync(ch.feedback)) return [];
  let from = readCursor(ch);
  const size = statSync(ch.feedback).size;
  if (from > size) from = 0;
  if (from === size) return [];
  const buf = Buffer.alloc(size - from);
  const fd = openSync(ch.feedback, "r");
  try {
    readSync(fd, buf, 0, buf.length, from);
  } finally {
    closeSync(fd);
  }
  const end = buf.lastIndexOf(0x0a);
  if (end < 0) return [];
  const items = buf.subarray(0, end).toString("utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Feedback);
  if (consume) {
    mkdirSync(ch.dir, { recursive: true });
    atomicWrite(ch.cursor, String(from + end + 1));
  }
  return items;
}

export async function waitFeedback(ch: Channel, timeoutMs: number): Promise<Feedback[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const got = takeFeedback(ch);
    if (got.length || Date.now() >= deadline) return got;
    await Bun.sleep(Math.min(100, Math.max(0, deadline - Date.now())));
  }
}

export function claimViewer(ch: Channel) {
  mkdirSync(ch.dir, { recursive: true });
  atomicWrite(ch.viewer, String(process.pid));
}

export function releaseViewer(ch: Channel) {
  try {
    if (readFileSync(ch.viewer, "utf8").trim() === String(process.pid)) rmSync(ch.viewer);
  } catch {}
}

/** Whether a `pairtty view` process for this channel is alive (a stale pid file counts as no viewer). */
export function viewerRunning(ch: Channel): boolean {
  try {
    const pid = Number(readFileSync(ch.viewer, "utf8"));
    if (!pid) return false;
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function clearChannel(ch: Channel) {
  rmSync(ch.docs, { recursive: true, force: true });
  rmSync(ch.feedback, { force: true });
  rmSync(ch.cursor, { force: true });
}
