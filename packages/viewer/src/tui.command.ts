import chalk from "chalk";
import { appendFileSync, mkdirSync, watch } from "node:fs";
import { appendFeedback } from "@pairtty/store/feedback/feedback.repository";
import { claimViewer, releaseViewer } from "@pairtty/store/viewers.repository";
import { listDocs, loadDoc } from "@pairtty/store/doc/doc.repository";
import { listSessions, session } from "@pairtty/store/session/session.repository";
import type { Session } from "@pairtty/store/session/session.model";
import { frame } from "./frame.view.ts";
import { paint, type Painted } from "./paint.view.ts";
import { imageBase64, imageFiles } from "@pairtty/ui/image.repository";
import { deleteImage, transmit } from "@pairtty/ui/kitty.model";
import { inputReader } from "./keys.model.ts";
import { runAction } from "@pairtty/ui/action/action.usecase";
import { statementSource } from "@pairtty/ui/lang/lang.model";
import type { Doc } from "@pairtty/store/doc/doc.model";
import type { FeedbackDraft } from "@pairtty/store/feedback/feedback.model";
import { setTheme } from "@pairtty/ui/palette.model";
import type { ThemeSetting } from "./theme.model.ts";
import { initial, type Effect, type Event, type State } from "./state/state.model.ts";
import { reduce } from "./state/state.usecase.ts";
import { askTerminal, copyToClipboard, out } from "./terminal.repository.ts";

// Presses (1000), drags (1002), every motion for hover (1003), SGR coordinates (1006).
const MOUSE_ON = "\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h";
const MOUSE_OFF = "\x1b[?1003l\x1b[?1002l\x1b[?1000l\x1b[?1006l";
const PASTE_ON = "\x1b[?2004h";
const PASTE_OFF = "\x1b[?2004l";
const RESTORE = MOUSE_OFF + PASTE_OFF + "\x1b[?2026l\x1b[0m\x1b[2J\x1b[?25h\x1b[?1049l";

function about(doc: Doc | null, fb: FeedbackDraft): { statement?: string; title?: string } {
  if (doc?.id !== fb.docId) return {};
  return "statementId" in fb ? { statement: statementSource(doc.source, fb.statementId), title: doc.title } : { title: doc.title };
}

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
    files: imageFiles,
    session: ch.name,
    pinned: pin !== null || listSessions().length > 0,
  });
  const sent = new Set<number>();
  let acting = Promise.resolve();
  let trace = process.env.PAIRTTY_TRACE;
  let quitting = false;

  // What the terminal shows, as far as the viewer knows. Null where it cannot know: before the first paint and after a resize.
  let painted: Painted | null = null;
  const draw = () => {
    const f = frame(state);
    let pre = "";
    for (const im of f.images) {
      if (sent.has(im.id)) continue;
      try {
        pre += transmit(im.id, imageBase64(im.path), im.cols, im.rows);
        sent.add(im.id);
      } catch {}
    }
    const next: Painted = { cols: state.cols, lines: f.lines, cursor: f.cursor };
    const bytes = pre + paint(painted, next);
    painted = next;
    if (bytes) out(bytes);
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
      if (e.type === "act")
        // One answer at a time, each on the variables the one before left: two Sends can arrive in one read.
        acting = acting.then(async () => {
          const vars = state.doc?.id === e.docId ? state.vars : e.vars;
          dispatch({ type: "acted", act: e, outcome: await runAction(e.source, vars, e.statementId, e.answer) });
        });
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
    if (!quitting && (changed || r.effects.length)) draw();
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
  process.stdout.on("resize", () => {
    painted = null;
    dispatch({ type: "resize", cols: process.stdout.columns, rows: process.stdout.rows });
  });
  for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"] as const) process.on(sig, () => quit(0));
  process.on("uncaughtException", (e) => quit(1, e));
  process.on("unhandledRejection", (e) => quit(1, e));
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
  draw();
  refresh();
}
