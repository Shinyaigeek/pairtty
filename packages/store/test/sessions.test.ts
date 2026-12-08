import { expect, test } from "bun:test";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { freshSession, item, real, store } from "./hold.ts";
import type { Doc, DocId } from "../src/doc/doc.model.ts";

const home = () => process.env.PAIRTTY_HOME!;
const doc = (session: string, id: string): Doc => ({ id: id as DocId, session, source: "root = Text(1)", baseDir: "/", createdAt: "2026-11-26T00:00:00Z" });

function withProcess<T>(props: { ppid?: number; platform?: string }, run: () => T): T {
  const saved = Object.fromEntries(Object.keys(props).map((k) => [k, Object.getOwnPropertyDescriptor(process, k)!]));
  for (const [k, value] of Object.entries(props)) Object.defineProperty(process, k, { value, configurable: true });
  try {
    return run();
  } finally {
    for (const [k, d] of Object.entries(saved)) Object.defineProperty(process, k, d);
  }
}

function claudeNamed(): { pid: number; stop: () => void } {
  const dir = real.mkdtempSync(join(home(), "bin-"));
  symlinkSync(Bun.which("sleep")!, join(dir, "claude"));
  const child = Bun.spawn([join(dir, "claude"), "30"]);
  const comm = `/proc/${child.pid}/comm`;
  for (let i = 0; i < 200 && real.existsSync(comm) && real.readFileSync(comm, "utf8").trim() !== "claude"; i++) Bun.sleepSync(5);
  return { pid: child.pid, stop: () => child.kill() };
}

test("listSessions is empty before anything was ever drawn", () => {
  freshSession();
  real.rmSync(home(), { recursive: true });
  expect(store.listSessions()).toEqual([]);
});

test("listSessions lists sessions with docs newest first, labelled by the directory the agent drew from", () => {
  freshSession();
  store.saveDoc(store.session("older"), doc("older", "001"));
  store.saveDoc(store.session("newer"), doc("newer", "003"));
  store.saveDoc(store.session("newer"), doc("newer", "002"));
  store.saveDoc(store.session("nometa"), doc("nometa", "000"));
  real.rmSync(store.session("nometa").meta);
  real.mkdirSync(store.session("empty").docs, { recursive: true });
  real.mkdirSync(join(home(), "not a session", "docs"), { recursive: true });
  real.writeFileSync(join(home(), "not a session", "docs", "x.json"), "{}");
  const cwd = process.cwd().split("/").at(-1);
  expect(store.listSessions()).toEqual([
    { name: "newer", label: `${cwd} · newer`, latest: "003" as DocId, viewer: false },
    { name: "older", label: `${cwd} · older`, latest: "001" as DocId, viewer: false },
    { name: "nometa", label: "nometa", latest: "000" as DocId, viewer: false },
  ]);
});

test("listSessions marks a session another live viewer shows, but not the one this viewer shows", () => {
  const mine = freshSession();
  store.saveDoc(mine, doc(mine.name, "001"));
  store.saveDoc(store.session("watched"), doc("watched", "002"));
  store.claimViewer(mine);
  real.writeFileSync(join(home(), "viewers", "1-other.json"), JSON.stringify({ pid: 1, session: "watched" }));
  try {
    expect(store.listSessions().map((s) => [s.name, s.viewer])).toEqual([
      ["watched", true],
      [mine.name, false],
    ]);
  } finally {
    store.releaseViewer();
  }
});

test("a viewer file that is not JSON is skipped", () => {
  const ch = freshSession();
  store.claimViewer(ch);
  real.writeFileSync(join(home(), "viewers", "9-torn.json"), "{");
  try {
    expect(store.liveViewers()).toEqual([{ pid: process.pid, session: ch.name }]);
  } finally {
    store.releaseViewer();
  }
});

test("a doc file that is not JSON, or not shaped like a doc, loads as nothing", () => {
  const ch = freshSession();
  real.mkdirSync(ch.docs, { recursive: true });
  real.writeFileSync(join(ch.docs, "torn.json"), "{");
  real.writeFileSync(join(ch.docs, "untitled.json"), JSON.stringify({ ...doc(ch.name, "untitled"), title: 3 }));
  real.writeFileSync(join(ch.docs, "fine.json"), JSON.stringify(doc(ch.name, "fine")));
  expect(["torn", "untitled", "fine"].map((id) => store.loadDoc(ch, id as DocId)?.id ?? null)).toEqual([null, null, "fine" as DocId]);
});

test("a doc saved while its stream is open loads as streaming, one saved after it does not, and any other value of the field loads as nothing", () => {
  const ch = freshSession();
  store.saveDoc(ch, { ...doc(ch.name, "d"), streaming: true });
  expect(store.loadDoc(ch, "d" as DocId)?.streaming).toBe(true);
  store.saveDoc(ch, doc(ch.name, "d"));
  expect(store.loadDoc(ch, "d" as DocId)).toEqual(doc(ch.name, "d"));
  real.writeFileSync(join(ch.docs, "odd.json"), JSON.stringify({ ...doc(ch.name, "odd"), streaming: false }));
  expect(store.loadDoc(ch, "odd" as DocId)).toBeNull();
});

test("reading feedback from a session whose path is a file reports the error instead of reading as empty", () => {
  freshSession();
  real.writeFileSync(join(home(), "flat"), "");
  expect(() => store.takeFeedback(store.session("flat"))).toThrow(expect.objectContaining({ code: "ENOTDIR" }));
});

test("clearSession empties a session and later feedback still reaches the agent", () => {
  const ch = freshSession();
  store.saveDoc(ch, doc(ch.name, "001"));
  store.appendFeedback(ch, item("before"));
  store.clearSession(ch);
  expect(store.listDocs(ch)).toEqual([]);
  expect(real.existsSync(ch.meta)).toBe(false);
  expect(store.takeFeedback(ch)).toEqual([]);
  store.appendFeedback(ch, item("after"));
  expect(store.takeFeedback(ch).map((f) => (f as { text: string }).text)).toEqual(["after"]);
});

test("agentProcess is null when the parent is init", () => {
  freshSession();
  expect(withProcess({ ppid: 1 }, () => store.agentProcess())).toBeNull();
});

test("agentProcess is null when the parent process is gone", () => {
  freshSession();
  expect(withProcess({ ppid: 2147483646 }, () => store.agentProcess())).toBeNull();
  expect(withProcess({ ppid: 2147483646, platform: "darwin" }, () => store.agentProcess())).toBeNull();
});

test("agentProcess finds the nearest process named claude, through /proc on Linux and through ps elsewhere", () => {
  freshSession();
  const claude = claudeNamed();
  try {
    expect(withProcess({ ppid: claude.pid }, () => store.agentProcess())).toBe(claude.pid);
    expect(withProcess({ ppid: claude.pid, platform: "darwin" }, () => store.agentProcess())).toBe(claude.pid);
  } finally {
    claude.stop();
  }
});

test("without a pane or a pinned session, an agent under claude gets the claude-<pid> session", () => {
  freshSession();
  const claude = claudeNamed();
  const keys = ["PAIRTTY_SESSION", "HERDR_PANE_ID", "TMUX_PANE", "ZELLIJ_PANE_ID", "WEZTERM_PANE", "KITTY_WINDOW_ID"];
  const saved = keys.map((k) => process.env[k]);
  for (const k of keys) delete process.env[k];
  try {
    expect(withProcess({ ppid: claude.pid }, () => store.agentSessionName())).toBe(`claude-${claude.pid}`);
    expect(withProcess({ ppid: 1 }, () => store.agentSessionName())).toBe("default");
  } finally {
    keys.forEach((k, i) => (saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i])));
    claude.stop();
  }
});
