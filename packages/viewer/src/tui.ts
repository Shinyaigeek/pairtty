import chalk from "chalk";
import { appendFileSync, mkdirSync, watch } from "node:fs";
import { appendFeedback, claimViewer, listDocs, listSessions, loadDoc, releaseViewer, session, type Session } from "@pairtty/store/store";
import { frame } from "./frame.ts";
import { answersQuery, deleteImage, QUERY, transmit } from "@pairtty/ui/kitty";
import { inputReader } from "./keys.ts";
import type { CellPx } from "@pairtty/ui/context";
import { statementSource } from "@pairtty/ui/lang";
import type { Doc, FeedbackDraft } from "@pairtty/store/types";
import { setTheme, type Theme } from "@pairtty/ui/ink/lines";
import { BACKGROUND_QUERY, themeFromReply, type ThemeSetting } from "./theme.ts";
import { initial, reduce, type Effect, type Event, type State } from "./state.ts";

const out = (s: string) => process.stdout.write(s);

const DEFAULT_CELL: CellPx = { w: 9, h: 18 };

/** The terminal's side of the startup query. `listen` returns the function that stops listening. */
export type Terminal = { write(s: string): void; listen(onData: (d: string) => void): () => void };

// Button presses and drags (1002), every motion for hover (1003), SGR coordinates (1006), bracketed paste (2004).
const MOUSE_ON = "\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h";
const MOUSE_OFF = "\x1b[?1003l\x1b[?1002l\x1b[?1000l\x1b[?1006l";
const PASTE_ON = "\x1b[?2004h";
const PASTE_OFF = "\x1b[?2004l";
const RESTORE = MOUSE_OFF + PASTE_OFF + "\x1b[?2026l\x1b[0m\x1b[2J\x1b[?25h\x1b[?1049l";

const CLIPBOARD_TOOLS = [["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"], ["pbcopy"]];

/** The local command that takes text on stdin into the clipboard. PAIRTTY_CLIPBOARD=0 turns it off, any other value is the command. */
export function clipboardTool(env: Record<string, string | undefined>, which: (bin: string) => string | null): string[] | null {
  if (env.PAIRTTY_CLIPBOARD === "0") return null;
  if (env.PAIRTTY_CLIPBOARD) return env.PAIRTTY_CLIPBOARD.split(" ").filter(Boolean);
  const tools = env.WAYLAND_DISPLAY ? [["wl-copy"], ...CLIPBOARD_TOOLS] : CLIPBOARD_TOOLS;
  return tools.find((t) => which(t[0]!)) ?? null;
}

// OSC 52 reaches the terminal even over ssh; the local tool covers terminals and tmux setups that drop OSC 52.
function copyToClipboard(text: string) {
  out(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
  const tool = clipboardTool(process.env, Bun.which);
  if (!tool) return;
  try {
    Bun.spawn(tool, { stdin: new TextEncoder().encode(text), stdout: "ignore", stderr: "ignore" });
  } catch {}
}

/** What an item is about, from the doc it was sent on, so the agent can still tell after its context is gone. */
function about(doc: Doc | null, fb: FeedbackDraft): { statement?: string; title?: string } {
  if (doc?.id !== fb.docId) return {};
  return "statementId" in fb ? { statement: statementSource(doc.source, fb.statementId), title: doc.title } : { title: doc.title };
}

/**
 * Ask the terminal, in one round trip that the DA1 answer ends, whether it speaks kitty graphics and how big a cell
 * is (unless PAIRTTY_IMAGES=0), and its background colour when the theme is `auto`. PAIRTTY_IMAGES=1 forces images.
 */
export async function askTerminal(
  setting: ThemeSetting,
  env: Record<string, string | undefined>,
  term: Terminal,
): Promise<{ images: CellPx | false; theme: Theme }> {
  const images = env.PAIRTTY_IMAGES !== "0";
  const fixed = setting === "auto" ? null : setting;
  if (!images && fixed) return { images: false, theme: fixed };
  const buf = await new Promise<string>((resolve) => {
    let buf = "";
    let answered = false;
    const finish = () => {
      stop();
      resolve(buf);
    };
    let timer = setTimeout(finish, 400);
    const stop = term.listen((d) => {
      buf += d;
      if (answered || !/\x1b\[\?[\d;]*c/.test(buf)) return;
      answered = true;
      clearTimeout(timer);
      // The cell-size query goes after DA1 in the kitty query, so its answer can trail the DA1 answer.
      if (images) timer = setTimeout(finish, 20);
      else finish();
    });
    term.write((fixed ? "" : BACKGROUND_QUERY) + (images ? QUERY + "\x1b[16t" : "\x1b[c"));
  });
  const theme = fixed ?? themeFromReply(buf) ?? "dark";
  if (!images || (!answersQuery(buf) && env.PAIRTTY_IMAGES !== "1")) return { images: false, theme };
  const m = /\x1b\[6;(\d+);(\d+)t/.exec(buf);
  return { images: m && Number(m[1]) > 0 && Number(m[2]) > 0 ? { w: Number(m[2]), h: Number(m[1]) } : DEFAULT_CELL, theme };
}

/** Open the viewer on `pin`, or, with no pin, on whichever session draws most recently, with the `theme` the user set. */
export async function runViewer(pin: string | null, theme: ThemeSetting) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error("pairtty view needs an interactive terminal");
    process.exit(1);
  }
  // The frame is truecolor, and kitty placeholders encode the image id in an exact 24-bit colour.
  chalk.level = 3;
  let ch: Session = session(pin ?? listSessions()[0]?.name ?? "default");
  mkdirSync(ch.docs, { recursive: true });
  claimViewer(ch);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  out("\x1b[?1049h\x1b[?25l\x1b[2J");
  const { images, theme: picked } = await askTerminal(theme, process.env, {
    write: out,
    listen(onData) {
      const h = (d: Buffer) => onData(d.toString("latin1"));
      process.stdin.on("data", h);
      return () => process.stdin.off("data", h);
    },
  });
  setTheme(picked);
  out((process.env.PAIRTTY_MOUSE === "0" ? "" : MOUSE_ON) + PASTE_ON);

  let state: State = initial({
    cols: process.stdout.columns || 80,
    rows: process.stdout.rows || 24,
    images,
    session: ch.name,
    pinned: pin !== null || listSessions().length > 0,
  });
  const sent = new Set<number>();
  let trace = process.env.PAIRTTY_TRACE;
  let quitting = false;

  const paint = () => {
    const f = frame(state);
    let pre = "";
    for (const im of f.images) {
      if (sent.has(im.id)) continue;
      try {
        pre += transmit(im.id, im.path, im.cols, im.rows);
        sent.add(im.id);
      } catch {}
    }
    const caret = f.cursor ? `\x1b[${f.cursor.row + 1};${f.cursor.col + 1}H\x1b[?25h` : "\x1b[?25l";
    out(pre + "\x1b[?2026h\x1b[?25l\x1b[H" + f.lines.join("\r\n") + caret + "\x1b[?2026l");
    if (trace && state.doc) {
      appendFileSync(trace, `first-paint-ms ${performance.now().toFixed(1)}\n`);
      trace = undefined;
    }
  };

  const run = (effects: Effect[]) => {
    for (const e of effects) {
      if (e.type === "quit") return quit(0);
      if (e.type === "copy") copyToClipboard(e.text);
      if (e.type === "emit") appendFeedback(ch, { ...e.feedback, ...about(state.doc, e.feedback), at: new Date().toISOString() });
      if (e.type === "switch") {
        ch = session(e.session);
        claimViewer(ch);
        watchDocs();
        last = "";
        refresh();
      }
      if (e.type === "load") {
        const doc = loadDoc(ch, e.id);
        if (doc) dispatch({ type: "loaded", doc });
      }
      if (e.type === "summarize") dispatch({ type: "summaries", docs: e.ids.flatMap((id) => loadDoc(ch, id) ?? []) });
    }
  };
  const dispatch = (ev: Event) => {
    if (quitting) return;
    const r = reduce(state, ev);
    const changed = r.state !== state;
    state = r.state;
    run(r.effects);
    if (!quitting && (changed || r.effects.length)) paint();
  };

  const quit = (code: number, error?: unknown) => {
    if (quitting) return;
    quitting = true;
    out([...sent].map(deleteImage).join("") + RESTORE);
    try {
      process.stdin.setRawMode(false);
    } catch {}
    releaseViewer();
    if (error) console.error(error);
    process.exit(code);
  };

  const reader = inputReader();
  let flushTimer: Timer | null = null;
  process.stdin.on("data", (d: Buffer) => {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    for (const ev of reader.feed(d)) dispatch(ev);
    const wait = reader.msUntilFlush();
    if (wait !== null)
      flushTimer = setTimeout(() => {
        flushTimer = null;
        for (const ev of reader.flush()) dispatch(ev);
      }, wait);
  });
  process.stdout.on("resize", () => dispatch({ type: "resize", cols: process.stdout.columns, rows: process.stdout.rows }));
  for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"] as const) process.on(sig, () => quit(0));
  process.on("uncaughtException", (e) => quit(1, e));
  process.on("unhandledRejection", (e) => quit(1, e));
  // Last resort for any exit path that skipped quit(): never leave the pane reporting mouse moves.
  process.on("exit", () => {
    if (!quitting) process.stdout.write(RESTORE);
  });

  let pending: Timer | null = null;
  let last = "";
  let lastSessions: string | null = null;
  const refresh = () => {
    const list = listSessions();
    const sessionsSig = list.map((x) => `${x.name}=${x.latest}=${x.label}=${x.viewer}`).join(",");
    if (sessionsSig !== lastSessions) {
      lastSessions = sessionsSig;
      dispatch({ type: "sessions", list });
    }
    const ids = listDocs(ch);
    const sig = `${ch.name}:${ids.join(",")}`;
    if (sig !== last) {
      last = sig;
      dispatch({ type: "docs", ids });
    }
    reloadShown();
  };
  const reloadShown = () => {
    if (!state.doc) return;
    const fresh = loadDoc(ch, state.doc.id);
    if (fresh) dispatch({ type: "loaded", doc: fresh });
  };
  let watcher: ReturnType<typeof watch> | null = null;
  // Only the session on screen is watched; the others are noticed by the one-second poll.
  function watchDocs() {
    watcher?.close();
    mkdirSync(ch.docs, { recursive: true });
    watcher = watch(ch.docs, () => {
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        refresh();
      }, 25);
    });
  }
  watchDocs();
  setInterval(refresh, 1000);
  paint();
  refresh();
}
