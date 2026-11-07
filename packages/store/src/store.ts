import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { Doc, DocId, Feedback } from "./types.ts";

/**
 * The filesystem is the bus: docs are files, feedback is an append-only JSONL log.
 * Each agent writes to its own session, so two agents never draw over each other.
 */
export type Session = { name: string; dir: string; docs: string; feedback: string; cursor: string; meta: string };
export type SessionInfo = { name: string; label: string; latest: DocId | null };

const root = () => process.env.PAIRTTY_HOME || join(homedir(), ".pairtty");
const viewerFile = () => join(root(), "viewer.json");

/**
 * The session an agent writes to. The terminal pane identifies the agent: the CLI and the MCP server
 * both see HERDR_PANE_ID (or TMUX_PANE), while Claude Code's own session id differs between them.
 */
export function agentSessionName(explicit?: string): string {
  const raw = explicit || process.env.PAIRTTY_SESSION || process.env.HERDR_PANE_ID || process.env.TMUX_PANE || "default";
  return raw.replace(/[^\w.-]/g, "_");
}

const validName = (name: string) => /^[\w.-]+$/.test(name) && !/^\.+$/.test(name);

export function session(name: string): Session {
  if (!validName(name)) throw new Error(`invalid session name "${name}" (letters, digits, . _ - only, not just dots)`);
  const dir = join(root(), name);
  return { name, dir, docs: join(dir, "docs"), feedback: join(dir, "feedback.jsonl"), cursor: join(dir, "cursor"), meta: join(dir, "meta.json") };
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

export function saveDoc(ch: Session, doc: Doc) {
  mkdirSync(ch.docs, { recursive: true });
  atomicWrite(ch.meta, JSON.stringify({ cwd: process.cwd() }));
  atomicWrite(join(ch.docs, `${doc.id}.json`), JSON.stringify(doc));
}

/** Sessions that hold docs, most recently drawn first. */
export function listSessions(): SessionInfo[] {
  if (!existsSync(root())) return [];
  const out: SessionInfo[] = [];
  for (const name of readdirSync(root())) {
    if (!validName(name)) continue;
    const ch = session(name);
    const ids = listDocs(ch);
    if (!ids.length) continue;
    let cwd = "";
    try {
      cwd = JSON.parse(readFileSync(ch.meta, "utf8")).cwd ?? "";
    } catch {}
    out.push({ name, label: cwd ? `${basename(cwd)} · ${name}` : name, latest: ids.at(-1)! });
  }
  return out.sort((a, b) => (a.latest! < b.latest! ? 1 : -1));
}

export function listDocs(ch: Session): DocId[] {
  if (!existsSync(ch.docs)) return [];
  return readdirSync(ch.docs)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5) as DocId)
    .sort();
}

export function loadDoc(ch: Session, id: DocId): Doc | null {
  try {
    return JSON.parse(readFileSync(join(ch.docs, `${id}.json`), "utf8")) as Doc;
  } catch {
    return null;
  }
}

export function appendFeedback(ch: Session, fb: Feedback) {
  mkdirSync(ch.dir, { recursive: true });
  appendFileSync(ch.feedback, JSON.stringify(fb) + "\n");
}

const readCursor = (ch: Session) => {
  try {
    return Number(readFileSync(ch.cursor, "utf8")) || 0;
  } catch {
    return 0;
  }
};

/** Feedback appended since the consumed cursor. Only complete lines count; `consume` advances the cursor past them. */
export function takeFeedback(ch: Session, consume = true): Feedback[] {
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

export async function waitFeedback(ch: Session, timeoutMs: number): Promise<Feedback[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const got = takeFeedback(ch);
    if (got.length || Date.now() >= deadline) return got;
    await Bun.sleep(Math.min(100, Math.max(0, deadline - Date.now())));
  }
}

/** Record which session this viewer shows. Called at start and on every switch. */
export function claimViewer(ch: Session) {
  mkdirSync(root(), { recursive: true });
  atomicWrite(viewerFile(), JSON.stringify({ pid: process.pid, session: ch.name }));
}

export function releaseViewer() {
  try {
    if (JSON.parse(readFileSync(viewerFile(), "utf8")).pid === process.pid) rmSync(viewerFile());
  } catch {}
}

/** The session the live `pairtty view` shows, or null when none runs (a stale file counts as none). */
export function viewerSession(): string | null {
  try {
    const v = JSON.parse(readFileSync(viewerFile(), "utf8")) as { pid: number; session: string };
    process.kill(v.pid, 0);
    return v.session;
  } catch {
    return null;
  }
}

export function clearSession(ch: Session) {
  rmSync(ch.docs, { recursive: true, force: true });
  rmSync(ch.feedback, { force: true });
  rmSync(ch.cursor, { force: true });
  rmSync(ch.meta, { force: true });
}
