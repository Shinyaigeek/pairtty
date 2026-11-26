import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  fstatSync,
  writeFileSync,
  linkSync,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { Doc, DocId, Feedback } from "./types.ts";

/**
 * The filesystem is the bus: docs are files, feedback is an append-only JSONL log.
 * Each agent writes to its own session, so two agents never draw over each other.
 */
/** `launches`: one file per viewer pane `pairtty show` opened for the session (formal/decisions/0006). */
export type Session = { name: string; dir: string; docs: string; feedback: string; claims: string; cursor: string; meta: string; launches: string };
/** `viewer`: another running viewer shows this session, so its new docs are already in front of the user. */
export type SessionInfo = { name: string; label: string; latest: DocId | null; viewer: boolean };

export const root = () => process.env.PAIRTTY_HOME || join(homedir(), ".pairtty");
const viewersDir = () => join(root(), "viewers");
// A reader removes a dead pid's file by name. The token keeps a new viewer that got the same pid from writing that name (formal/decisions/0005).
const viewerToken = Math.random().toString(36).slice(2, 10);
const ownViewerFile = () => join(viewersDir(), `${process.pid}-${viewerToken}.json`);

/** The variables that name the agent's terminal pane, innermost multiplexer first: tmux or zellij can run inside WezTerm or kitty. */
export const PANE_VARS = ["HERDR_PANE_ID", "TMUX_PANE", "ZELLIJ_PANE_ID", "WEZTERM_PANE", "KITTY_WINDOW_ID"] as const;
export type PaneVar = (typeof PANE_VARS)[number];

/**
 * The session an agent writes to. The terminal pane identifies the agent: the CLI and the MCP server
 * both see its PANE_VARS. Outside a pane, both descend from the Claude Code process;
 * Claude Code's session id would not do, since /clear changes it for the CLI but not the MCP server.
 */
export function agentSessionName(explicit?: string): string {
  const pane = PANE_VARS.map((v) => process.env[v]).find(Boolean);
  const raw = explicit || process.env.PAIRTTY_SESSION || pane || claudeSession() || "default";
  return raw.replace(/[^\w.-]/g, "_");
}

function claudeSession(): string | null {
  const pid = agentProcess();
  return pid === null ? null : `claude-${pid}`;
}

/** The pid of the nearest ancestor process named `claude`. The MCP server does not see CLAUDE_PID, so walk up instead. */
export function agentProcess(): number | null {
  let pid = process.ppid;
  for (let hop = 0; hop < 32 && pid > 1; hop++) {
    const p = parentAndName(pid);
    if (!p) return null;
    if (p.name === "claude") return pid;
    pid = p.ppid;
  }
  return null;
}

function parentAndName(pid: number): { ppid: number; name: string } | null {
  try {
    if (process.platform === "linux") {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      // The comm before the last ")" may itself hold spaces and parentheses; state and ppid follow it.
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      return { ppid, name: readFileSync(`/proc/${pid}/comm`, "utf8").trim() };
    }
    const m = /^\s*(\d+)\s+(.+)$/.exec(
      Bun.spawnSync(["ps", "-o", "ppid=,comm=", "-p", String(pid)])
        .stdout.toString()
        .trim(),
    );
    return m ? { ppid: Number(m[1]), name: basename(m[2]!) } : null;
  } catch {
    return null;
  }
}

const validName = (name: string) => /^[\w.-]+$/.test(name) && !/^\.+$/.test(name);

const MAX_DOC_ID = 64;

/** A doc id from outside (a flag or a tool argument), or why it cannot name a file in `docs/`. */
export function parseDocId(raw: string): { id: DocId } | { error: string } {
  if (!raw) return { error: "the doc id is empty" };
  if (raw.length > MAX_DOC_ID) return { error: `the doc id is ${raw.length} characters long; doc ids are at most ${MAX_DOC_ID}` };
  return validName(raw) ? { id: raw as DocId } : { error: `${raw} is not a doc id (letters, digits, . _ - only)` };
}

export function session(name: string): Session {
  if (!validName(name)) throw new Error(`invalid session name "${name}" (letters, digits, . _ - only, not just dots)`);
  const dir = join(root(), name);
  return {
    name,
    dir,
    docs: join(dir, "docs"),
    feedback: join(dir, "feedback.jsonl"),
    claims: join(dir, "claims"),
    cursor: join(dir, "cursor"),
    meta: join(dir, "meta.json"),
    launches: join(dir, "launches"),
  };
}

/** `pairtty prune` may remove an idle session's files and directories between two syscalls of a writer that just started on it. */
const gone = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

function atomicWrite(path: string, data: string) {
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

let seq = 0;
/**
 * Sortable id: base36 millisecond time, then a per-process counter and random suffix. The counter has a fixed width,
 * so ids one process makes within a millisecond sort in the order it made them; two processes in one millisecond sort at random.
 */
export function newDocId(): DocId {
  const ts = Date.now().toString(36).padStart(9, "0");
  return `${ts}-${(seq++).toString(36).padStart(6, "0")}${Math.random().toString(36).slice(2, 6)}` as DocId;
}

/** Every key saveDoc has ever written to meta.json. Prune trusts a directory only when its meta.json has no other key, so keep old keys here. */
const META_KEYS = ["cwd"] as const;
type Meta = Record<(typeof META_KEYS)[number], string>;

export function isMeta(v: unknown): v is Meta {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    Object.keys(v).every((k) => (META_KEYS as readonly string[]).includes(k)) &&
    typeof (v as Meta).cwd === "string"
  );
}

/** Starts over when a prune or a clear removed docs/ or a tmp under it (formal/decisions/0003, 0007). */
export function saveDoc(ch: Session, doc: Doc) {
  const meta: Meta = { cwd: process.cwd() };
  for (;;) {
    mkdirSync(ch.docs, { recursive: true });
    try {
      atomicWrite(ch.meta, JSON.stringify(meta));
      atomicWrite(join(ch.docs, `${doc.id}.json`), JSON.stringify(doc));
      return;
    } catch (e) {
      if (!gone(e)) throw e;
    }
  }
}

/** Sessions that hold docs, most recently drawn first. */
export function listSessions(): SessionInfo[] {
  if (!existsSync(root())) return [];
  const elsewhere = new Set(liveViewers().flatMap((v) => (v.pid === process.pid ? [] : [v.session])));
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
    out.push({ name, label: cwd ? `${basename(cwd)} · ${name}` : name, latest: ids.at(-1)!, viewer: elsewhere.has(name) });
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
    const doc = JSON.parse(readFileSync(join(ch.docs, `${id}.json`), "utf8"));
    return typeof doc?.id === "string" &&
      typeof doc.source === "string" &&
      typeof doc.baseDir === "string" &&
      typeof doc.createdAt === "string" &&
      (doc.title === undefined || typeof doc.title === "string")
      ? (doc as Doc)
      : null;
  } catch {
    return null;
  }
}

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

/** Where the feedback already handed out ends: the end of the claim with the largest start, or a cursor file an older pairtty left. */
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
    // A log shorter than what was handed out was removed by a pairtty older than claims/, such as an MCP server still running from before an update.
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

/**
 * Hand out the feedback past the last claim, once across every process taking from this session.
 * The claim is `claims/<from>`, made with link(2), which fails when another consumer already claimed from there.
 * formal/decisions/0001 is the model: a lock broken by its age let two consumers take the same lines.
 */
export function takeFeedback(ch: Session, consume = true): Feedback[] {
  return consume ? claimFeedback(ch, true) : (readNewFeedback(ch)?.items ?? []);
}

function claimFeedback(ch: Session, warn: boolean): Feedback[] {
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

/** Unconsumed feedback, read without consuming it and without warning about malformed lines. */
export const peekFeedbackQuietly = (ch: Session) => readNewFeedback(ch, false)?.items ?? [];

export async function waitFeedback(ch: Session, timeoutMs: number, opts: { consume?: boolean; signal?: AbortSignal } = {}): Promise<Feedback[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (opts.signal?.aborted) return [];
    const seen = takeFeedback(ch, false);
    if (seen.length && opts.consume === false) return seen;
    if (seen.length && opts.signal) {
      // A cancel may already be waiting to be read, and an item taken for a cancelled call is lost.
      await Bun.sleep(1);
      if (opts.signal.aborted) return [];
    }
    const got = seen.length ? takeFeedback(ch) : [];
    if (got.length || Date.now() >= deadline) return got;
    await Bun.sleep(Math.min(100, Math.max(0, deadline - Date.now())));
  }
}

/** Record which session this viewer shows, in a file only this process writes. Called at start and on every switch. */
export function claimViewer(ch: Session) {
  mkdirSync(viewersDir(), { recursive: true });
  atomicWrite(ownViewerFile(), JSON.stringify({ pid: process.pid, session: ch.name }));
}

export function releaseViewer() {
  rmSync(ownViewerFile(), { force: true });
}

/** EPERM means the process exists but belongs to another user. */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Each running `pairtty view` and the session it shows. A viewer that died without releasing counts as none, and its file is removed unless `dropDead` is false. */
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

/**
 * Remove the session's docs and drop its pending feedback. The feedback is claimed and handed to nobody, the way a consumer claims it,
 * so a consumer taking at the same moment either got it first or finds nothing; the log and claims/ stay (formal/decisions/0002).
 */
export function clearSession(ch: Session) {
  rmSync(ch.docs, { recursive: true, force: true });
  claimFeedback(ch, false);
  rmSync(`${ch.cursor}.lock`, { force: true });
  rmSync(ch.meta, { force: true });
}
