import { afterEach, expect, spyOn, test } from "bun:test";
import { EventEmitter } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import chalk from "chalk";
import { saveDoc } from "@pairtty/store/doc/doc.repository";
import { session } from "@pairtty/store/session/session.repository";
import type { Doc, DocId } from "@pairtty/store/doc/doc.model";
import { PALETTE, setTheme, THEMES } from "@pairtty/ui/palette.model";
import { runViewer } from "../src/tui.command.ts";
import { shownAfter } from "./terminal.ts";

const REPO = join(import.meta.dir, "../../..");
const ENTER_SCREEN = "\x1b[?1049h\x1b[?25l\x1b[2J";
const MOUSE_ON = "\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h";
const RESTORE = "\x1b[?1003l\x1b[?1002l\x1b[?1000l\x1b[?1006l\x1b[?2004l\x1b[?2026l\x1b[0m\x1b[2J\x1b[?25h\x1b[?1049l";
const EVENTS = ["SIGTERM", "SIGHUP", "SIGINT", "uncaughtException", "unhandledRejection", "exit"] as const;
const ENV = ["PAIRTTY_HOME", "PAIRTTY_IMAGES", "PAIRTTY_MOUSE", "PAIRTTY_TRACE", "PAIRTTY_CLIPBOARD"] as const;

class Exit extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
  }
}

const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) c();
  await Bun.sleep(40);
});

function swap<K extends "stdin" | "stdout">(key: K, value: unknown) {
  const saved = Object.getOwnPropertyDescriptor(process, key)!;
  Object.defineProperty(process, key, { value, configurable: true, writable: true });
  cleanups.push(() => Object.defineProperty(process, key, saved));
}

type Viewer = {
  home: string;
  written: string[];
  rawModes: boolean[];
  stdout: EventEmitter & { columns: number; rows: number };
  feed(s: string): void;
  screen(): string;
  until(what: string, ok: () => boolean): Promise<void>;
  exitOf(run: () => void): number | null;
  emit(event: (typeof EVENTS)[number], arg?: unknown): void;
};

const doc = (ch: string, id: string, source: string, title?: string): Doc => ({
  id: id as DocId,
  session: ch,
  title,
  source,
  baseDir: REPO,
  createdAt: "2026-11-26T00:00:00Z",
});
const draw = (ch: string, id: string, source: string, title?: string) => saveDoc(session(ch), doc(ch, id, source, title));
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b_[^\x1b]*\x1b\\|\x1b\][^\x07]*\x07/g, "");

function viewer(env: Partial<Record<(typeof ENV)[number], string>> = {}, tty = true, rawModeFails = false): Viewer {
  const savedEnv = ENV.map((k) => process.env[k]);
  const home = mkdtempSync(join(tmpdir(), "pairtty-tui-"));
  Object.assign(process.env, { PAIRTTY_HOME: home, PAIRTTY_IMAGES: "0", PAIRTTY_CLIPBOARD: "0", ...env });
  if (!env.PAIRTTY_MOUSE) delete process.env.PAIRTTY_MOUSE;
  if (!env.PAIRTTY_TRACE) delete process.env.PAIRTTY_TRACE;
  const before = EVENTS.map((e) => process.listeners(e as "exit"));
  const added = (e: (typeof EVENTS)[number]) =>
    process.listeners(e as "exit").filter((l) => !before[EVENTS.indexOf(e)]!.includes(l)) as ((arg?: unknown) => void)[];
  const level = chalk.level;
  cleanups.push(() => {
    for (const e of EVENTS) for (const l of added(e)) process.off(e, l);
    ENV.forEach((k, i) => (savedEnv[i] === undefined ? delete process.env[k] : (process.env[k] = savedEnv[i])));
    chalk.level = level;
    setTheme("dark");
    rmSync(home, { recursive: true, force: true });
  });

  const written: string[] = [];
  const rawModes: boolean[] = [];
  const stdin = Object.assign(new EventEmitter(), {
    isTTY: tty,
    setRawMode: (m: boolean) => {
      rawModes.push(m);
      if (rawModeFails && !m) throw new Error("EIO");
    },
    resume: () => {},
  });
  const stdout = Object.assign(new EventEmitter(), {
    isTTY: tty,
    columns: 60,
    rows: 16,
    write(s: string) {
      written.push(s);
      if (s.endsWith("\x1b[c") || s.endsWith("\x1b[16t"))
        setTimeout(() => stdin.emit("data", Buffer.from("\x1b]11;rgb:ffff/ffff/ffff\x07\x1b_Gi=31;OK\x1b\\\x1b[?62;22c\x1b[6;20;10t", "latin1")));
      return true;
    },
  });
  swap("stdin", stdin);
  swap("stdout", stdout);

  const exit = spyOn(process, "exit").mockImplementation((code) => {
    throw new Exit(Number(code));
  });
  const setInterval_ = globalThis.setInterval;
  const intervals: Timer[] = [];
  const every = spyOn(globalThis, "setInterval").mockImplementation(((f: () => void, ms: number) => {
    const t = setInterval_(f, ms);
    intervals.push(t);
    return t;
  }) as typeof setInterval);
  cleanups.push(() => {
    exit.mockRestore();
    every.mockRestore();
    for (const t of intervals) clearInterval(t);
  });
  cleanups.push(() => {
    try {
      for (const l of added("SIGTERM")) l();
    } catch (e) {
      if (!(e instanceof Exit)) throw e;
    }
  });

  const screen = () => stripAnsi(written.reduce(shownAfter, []).join("\r\n"));
  return {
    home,
    written,
    rawModes,
    stdout,
    feed: (s) => stdin.emit("data", Buffer.from(s, "latin1")),
    screen,
    async until(what, ok) {
      for (let i = 0; i < 200 && !ok(); i++) await Bun.sleep(10);
      if (!ok()) throw new Error(`timed out waiting for ${what}; screen:\n${screen()}`);
    },
    emit: (event, arg) => {
      for (const l of added(event)) l(arg);
    },
    exitOf(run) {
      try {
        run();
        return null;
      } catch (e) {
        if (e instanceof Exit) return e.code;
        throw e;
      }
    },
  };
}

const viewersOf = (home: string) =>
  existsSync(join(home, "viewers")) ? readdirSync(join(home, "viewers")).map((f) => JSON.parse(readFileSync(join(home, "viewers", f), "utf8")).session) : [];
const feedback = (home: string, ch: string) =>
  readFileSync(join(home, ch, "feedback.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

test("without an interactive terminal on both ends the viewer says so and exits 1", async () => {
  const v = viewer({}, false);
  const err = spyOn(console, "error").mockImplementation(() => {});
  cleanups.push(() => err.mockRestore());
  expect(await runViewer(null, "dark").catch((e: Exit) => e.code)).toBe(1);
  expect(err.mock.calls).toEqual([["pairtty view needs an interactive terminal"]]);
  expect(v.written).toEqual([]);
});

test("the viewer opens the newest session's doc on the alternate screen, and q gives the terminal back and releases the session", async () => {
  const v = viewer();
  draw("older", "001", `root = Text("older doc")`);
  draw("work", "002", `root = Text("hello from work")`);
  await runViewer(null, "dark");
  expect(v.written[0]).toBe(ENTER_SCREEN);
  expect(v.written).toContain(MOUSE_ON + "\x1b[?2004h");
  expect(v.rawModes).toEqual([true]);
  expect(viewersOf(v.home)).toEqual(["work"]);
  expect(v.screen()).toContain("hello from work");

  expect(v.exitOf(() => v.feed("q"))).toBe(0);
  expect(v.written.at(-1)).toBe(RESTORE);
  expect(v.rawModes).toEqual([true, false]);
  expect(viewersOf(v.home)).toEqual([]);
  const after = v.written.length;
  v.feed("q");
  expect(v.written.length).toBe(after);
});

test("with nothing drawn the viewer waits on the default session, without mouse reporting when it is off, and shows a doc once one is drawn", async () => {
  const trace = join(tmpdir(), `pairtty-trace-${process.pid}-${Date.now()}`);
  cleanups.push(() => rmSync(trace, { force: true }));
  const v = viewer({ PAIRTTY_MOUSE: "0", PAIRTTY_TRACE: trace });
  await runViewer(null, "dark");
  expect(viewersOf(v.home)).toEqual(["default"]);
  expect(v.written.join("")).not.toContain(MOUSE_ON);
  expect(existsSync(trace)).toBe(false);
  draw("default", "001", `root = Text("arrived later")`);
  await v.until("the drawn doc", () => v.screen().includes("arrived later"));
  expect(readFileSync(trace, "utf8")).toMatch(/^first-paint-ms \d+\.\d\n$/);
});

test("an ask and a comment reach the session's feedback with the doc's title, and a comment with the statement it is about", async () => {
  const v = viewer();
  draw("work", "001", `root = Stack([intro])\nintro = Text("hello")`, "Greeting");
  await runViewer("work", "dark");
  v.feed("a");
  v.feed("why\r");
  v.feed("\t");
  v.feed("c");
  v.feed("ok\r");
  expect(feedback(v.home, "work").map(({ at: _at, ...f }) => f)).toEqual([
    { docId: "001", kind: "ask", text: "why", title: "Greeting" },
    { docId: "001", statementId: "intro", kind: "comment", text: "ok", statement: `intro = Text("hello")`, title: "Greeting" },
  ]);
});

test("s switches to another session's doc and moves the viewer's claim there", async () => {
  const v = viewer();
  draw("a", "001", `root = Text("in a")`);
  draw("b", "002", `root = Text("in b")`);
  await runViewer("a", "dark");
  expect(v.screen()).toContain("in a");
  v.feed("s");
  await v.until("session b", () => v.screen().includes("in b"));
  expect(viewersOf(v.home)).toEqual(["b"]);
});

test("the history list shows the title of every doc in the session", async () => {
  const v = viewer();
  draw("work", "001", `root = Text("one")`, "First doc");
  draw("work", "002", `root = Text("two")`, "Second doc");
  await runViewer("work", "dark");
  v.feed("h");
  expect(v.screen()).toContain("First doc");
  expect(v.screen()).toContain("Second doc");
});

test("y copies the focused block to the terminal clipboard", async () => {
  const v = viewer();
  draw("work", "001", `root = Stack([intro])\nintro = Text("copy me")`);
  await runViewer("work", "dark");
  v.feed("\ty");
  expect(v.written).toContain(`\x1b]52;c;${Buffer.from("copy me").toString("base64")}\x07`);
});

test("a lone Esc counts once the reader stops waiting for the rest of a sequence", async () => {
  const v = viewer();
  draw("work", "001", `root = Text("hello")`);
  await runViewer("work", "dark");
  v.feed("/xyz");
  expect(v.screen()).toContain("/xyz");
  v.feed("\x1b");
  expect(v.screen()).toContain("/xyz");
  await v.until("the search to close", () => !v.screen().includes("/xyz"));
});

test("a resize redraws at the new width", async () => {
  const v = viewer();
  draw("work", "001", `root = Text("hello")`);
  await runViewer("work", "dark");
  const width = () => v.screen().split("\r\n").at(-1)!.length;
  expect(width()).toBe(60);
  Object.assign(v.stdout, { columns: 90, rows: 20 });
  v.stdout.emit("resize");
  expect(width()).toBe(90);
  expect(v.screen().split("\r\n")).toHaveLength(20);
});

test("a signal quits cleanly, an uncaught error quits with 1 after printing it, and an exit from elsewhere still restores the terminal", async () => {
  for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"] as const) {
    const v = viewer();
    await runViewer(null, "dark");
    expect(v.exitOf(() => v.emit(sig))).toBe(0);
    expect(v.written.at(-1)).toBe(RESTORE);
    for (const c of cleanups.splice(0).reverse()) c();
  }
  const boom = new Error("boom");
  for (const event of ["uncaughtException", "unhandledRejection"] as const) {
    const v = viewer();
    await runViewer(null, "dark");
    const err = spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(v.exitOf(() => v.emit(event, boom))).toBe(1);
      expect(err.mock.calls).toEqual([[boom]]);
    } finally {
      err.mockRestore();
    }
    expect(v.written.at(-1)).toBe(RESTORE);
    for (const c of cleanups.splice(0).reverse()) c();
  }
  const v = viewer();
  await runViewer(null, "dark");
  v.emit("exit", 0);
  expect(v.written.at(-1)).toBe(RESTORE);
});

test("with auto theme and images, the viewer asks the terminal, takes its light background, and sends each image once and deletes it on quit", async () => {
  const v = viewer({ PAIRTTY_IMAGES: "1" });
  draw("work", "001", `root = Stack([img, t])\nimg = Image("examples/assets/pairtty.png", "cap", 20)\nt = Text("below")`);
  await runViewer("work", "auto");
  expect(v.written.some((w) => w.includes("\x1b]11;?\x07"))).toBe(true);
  expect(PALETTE).toMatchObject(THEMES.light);
  const sends = () => v.written.filter((w) => w.includes("\x1b_Ga=T")).length;
  await v.until("the image", () => sends() > 0);
  const sent = sends();
  v.stdout.emit("resize");
  v.feed("j");
  expect(sends()).toBe(sent);
  expect(v.exitOf(() => v.feed("q"))).toBe(0);
  expect(v.written.at(-1)).toMatch(/^\x1b_Ga=d,d=I,i=\d+,q=2\x1b\\/);
});

test("a terminal that is already gone when raw mode is turned off still gets the restore and the release", async () => {
  const v = viewer({}, true, true);
  draw("work", "001", `root = Text("hello")`);
  await runViewer("work", "dark");
  expect(v.exitOf(() => v.feed("q"))).toBe(0);
  expect(v.rawModes).toEqual([true, false]);
  expect(v.written.at(-1)).toBe(RESTORE);
  expect(viewersOf(v.home)).toEqual([]);
});

test("an image whose file is gone by the time it scrolls into view is skipped, and the rest still draws", async () => {
  const v = viewer({ PAIRTTY_IMAGES: "1" });
  const png = join(v.home, "pic.png");
  copyFileSync(join(REPO, "examples/assets/pairtty.png"), png);
  const rows = JSON.stringify(Array.from({ length: 40 }, (_, i) => `row ${i}`));
  saveDoc(session("work"), {
    ...doc("work", "001", `root = Stack([rows, img, t])\nrows = List(${rows})\nimg = Image("pic.png", "cap", 20)\nt = Text("the end")`),
    baseDir: v.home,
  });
  await runViewer("work", "dark");
  await v.until("the doc", () => v.screen().includes("row 0"));
  rmSync(png);
  v.feed("G");
  expect(v.screen()).toContain("the end");
  expect(v.written.some((w) => w.includes("\x1b_Ga=T"))).toBe(false);
  expect(v.exitOf(() => v.feed("q"))).toBe(0);
  expect(v.written.at(-1)).toBe(RESTORE);
});
