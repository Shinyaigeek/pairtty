import type { CellPx } from "@pairtty/ui/context";
import type { FieldState, Interactive, Step } from "@pairtty/ui/library";
import { registry } from "@pairtty/ui/registry";
import type { Doc, DocId, FeedbackDraft, StatementId } from "@pairtty/store/types";
import type { SessionInfo } from "@pairtty/store/store";
import { editKey, emptyEditor, insert, layoutEditor, offsetAt, type Editor } from "./editor.ts";
import { blockOf, frame, hitAt, type Hit } from "./frame.ts";
import { listRow, summarize } from "./history.ts";
import { matches, PROMPT, queryField } from "./search.ts";
import { strWidth } from "@pairtty/ui/text/width";
import type { Key } from "@pairtty/ui/library";
import type { Input, Mouse } from "./keys.ts";
import { empty, focusedText, pointAt, selectedText, type Selection } from "./select.ts";
import { contentWidth, display, FIELD_LEFT, FIELD_TOP, fieldKey, fields, GUTTER, view, viewHeight, type Draft, type FieldKey, type Target } from "./view.ts";

export { contentWidth, view, viewHeight } from "./view.ts";

export type Mode = { kind: "idle" } | { kind: "history"; cursor: number; top: number } | { kind: "search"; editor: Editor; typing: boolean; at: number };

export type DocSummary = { title: string; createdAt: string };

export type State = {
  ids: DocId[];
  index: number;
  doc: Doc | null;
  /** Jump to each new doc as it arrives (true while looking at the latest one). */
  follow: boolean;
  cols: number;
  rows: number;
  scroll: number;
  focus: StatementId | null;
  /** The block under the mouse pointer. */
  hover: StatementId | null;
  /** Open comment and ask boxes, and Input fields with typed text, by field key. */
  drafts: Record<FieldKey, Draft>;
  draftsOfLeftDocs: Record<DocId, Record<FieldKey, Draft>>;
  /** Per session, the doc to return to: the one on screen when the user left, if it held a draft. */
  draftDocOfSession: Record<string, DocId>;
  /** The field that takes keystrokes; null while browsing. */
  active: FieldKey | null;
  local: Record<string, unknown>;
  commented: StatementId[];
  notice: string | null;
  images: CellPx | false;
  /** The session on screen. Feedback goes back to it. */
  session: string;
  /** True once the user (or --session) chose the session; until then the viewer adopts the latest one. */
  pinned: boolean;
  sessions: SessionInfo[];
  /** Latest doc of each session when the viewer last looked; null until the first session list arrives. */
  seen: Record<string, DocId | null> | null;
  selection: Selection | null;
  mode: Mode;
  summaries: Record<DocId, DocSummary>;
};

export type Event =
  | { type: "docs"; ids: DocId[] }
  | { type: "sessions"; list: SessionInfo[] }
  | { type: "loaded"; doc: Doc }
  | { type: "summaries"; docs: Doc[] }
  | { type: "resize"; cols: number; rows: number }
  | Input;

export type Effect =
  | { type: "load"; id: DocId }
  | { type: "switch"; session: string }
  | { type: "emit"; feedback: FeedbackDraft }
  | { type: "copy"; text: string }
  | { type: "summarize"; ids: DocId[] }
  | { type: "quit" };

export function initial(opts: { cols: number; rows: number; images: CellPx | false; session: string; pinned: boolean }): State {
  return {
    ids: [],
    index: -1,
    doc: null,
    follow: true,
    scroll: 0,
    focus: null,
    hover: null,
    drafts: {},
    draftsOfLeftDocs: {},
    draftDocOfSession: {},
    active: null,
    local: {},
    commented: [],
    notice: null,
    sessions: [],
    seen: null,
    selection: null,
    mode: { kind: "idle" },
    summaries: {},
    ...opts,
  };
}

const IDLE: Mode = { kind: "idle" };
const FRESH = { scroll: 0, focus: null, hover: null, drafts: {}, active: null, local: {}, commented: [], selection: null, mode: IDLE } satisfies Partial<State>;

type Result = { state: State; effects: Effect[] };
const done = (state: State, ...effects: Effect[]): Result => ({ state, effects });

const WHEEL_LINES = 3;

function clampScroll(s: State): State {
  const total = display(s).rows.length;
  return { ...s, scroll: Math.max(0, Math.min(s.scroll, total - viewHeight(s))) };
}

/** Scroll so rows [top, bottom) are in view, keeping `must` visible when the range is taller than the screen. */
function revealRows(s: State, top: number, bottom: number, must = top): State {
  const h = viewHeight(s);
  let scroll = s.scroll;
  if (bottom > scroll + h) scroll = bottom - h;
  if (top < scroll) scroll = top;
  if (must < scroll || must >= scroll + h) scroll = must - Math.floor(h / 2);
  return clampScroll({ ...s, scroll });
}

function reveal(s: State): State {
  const d = display(s);
  if (s.active) {
    const box = fields(s).find((b) => b.key === s.active);
    const start = d.boxStart.get(s.active!);
    if (box && start !== undefined) return revealRows(s, start, start + box.lines.length, start + FIELD_TOP + box.layout.cursor.row);
  }
  const f = view(s)?.focusables.find((x) => x.id === s.focus);
  if (!f) return s;
  return revealRows(s, d.rowOfLine[f.start]!, d.rowOfLine[Math.max(f.start, f.end - 1)]! + 1);
}

function keepDrafts(s: State): State {
  if (!s.doc) return s;
  const kept = Object.entries(s.drafts).filter(([, d]) => d.editor.text.trim());
  const { [s.doc.id]: _, ...draftsOfLeftDocs } = s.draftsOfLeftDocs;
  return { ...s, draftsOfLeftDocs: kept.length ? { ...draftsOfLeftDocs, [s.doc.id]: Object.fromEntries(kept) } : draftsOfLeftDocs };
}

/**
 * The drafts whose statement is still in `s.doc`: a comment box can go anywhere, an Input draft or a Choice's other text
 * needs its field, an ask box has no statement.
 */
function liveDrafts(s: State, drafts: Record<FieldKey, Draft>): Record<FieldKey, Draft> {
  const anchors = view(s)?.layout.anchors ?? [];
  const keeps = (t: Target) => (t.kind === "ask" ? true : t.kind === "input" ? isField(s, t.id) || ownsField(s, t.id) : anchors.some((a) => a.id === t.id));
  return Object.fromEntries(Object.entries(drafts).filter(([, d]) => keeps(d.target)));
}

function enterDoc(s: State, doc: Doc): State {
  const { [doc.id]: parked = {}, ...draftsOfLeftDocs } = s.draftsOfLeftDocs;
  const next = { ...s, doc, ...FRESH, draftsOfLeftDocs };
  return { ...next, drafts: liveDrafts(next, parked) };
}

/** The probe render and a replace that keeps no answers share this object, so `view`'s memo renders the new doc once. */
const NO_LOCAL: State["local"] = {};

function replaceDoc(s: State, doc: Doc): State {
  const old = s.doc!;
  if (doc.source === old.source && doc.title === old.title && doc.baseDir === old.baseDir) return s;
  // The new doc is probed with no interactive state: a statement that changed kind under its id would render state of the wrong shape.
  const before = new Map(view(s)!.layout.anchors.map((a) => [a.id as string, a]));
  const after = new Map(view({ ...s, doc, local: NO_LOCAL })!.layout.anchors.map((a) => [a.id as string, a]));
  const drawnUnchanged = (id: string) => {
    const a = after.get(id);
    const b = before.get(id);
    return !!a && !!b && a.kind === b.kind && JSON.stringify(a.props) === JSON.stringify(b.props);
  };
  const kept = Object.keys(s.local).filter(drawnUnchanged);
  const local = !kept.length ? NO_LOCAL : kept.length === Object.keys(s.local).length ? s.local : Object.fromEntries(kept.map((id) => [id, s.local[id]]));
  const next = { ...s, doc, local };
  const drafts = liveDrafts(next, s.drafts);
  const t = clampScroll({
    ...next,
    drafts,
    active: s.active && drafts[s.active] ? s.active : null,
    commented: s.commented.filter((id) => after.has(id)),
    focus: s.focus && view(next)!.focusables.some((f) => f.id === s.focus) ? s.focus : null,
    hover: null,
    selection: null,
  });
  return t.active ? reveal(t) : t;
}

function switchTo(s0: State, name: string): Result {
  if (name === s0.session) return done(s0);
  const s = keepDrafts(s0);
  const draftDocOfSession = s0.doc && s.draftsOfLeftDocs[s0.doc.id] ? { ...s.draftDocOfSession, [s0.session]: s0.doc.id } : s.draftDocOfSession;
  const info = s.sessions.find((x) => x.name === name);
  const seen = { ...s.seen, [name]: info?.latest ?? null };
  return done(
    {
      ...s,
      ...FRESH,
      draftDocOfSession,
      session: name,
      pinned: true,
      ids: [],
      index: -1,
      doc: null,
      follow: true,
      seen,
      notice: `session ${info?.label ?? name}`,
    },
    { type: "switch", session: name },
  );
}

/** The next session after this one, newest-drawn first; unread ones come before read ones. */
function nextSession(s: State): Result {
  const others = s.sessions.filter((x) => x.name !== s.session);
  if (!others.length) return done({ ...s, notice: "no other session has drawn anything" });
  const fresh = others.filter((x) => !x.viewer && s.seen && x.latest !== (s.seen[x.name] ?? null));
  if (fresh.length) return switchTo(s, fresh[0]!.name);
  const order = s.sessions.map((x) => x.name);
  const i = order.indexOf(s.session);
  return switchTo(s, order[(i + 1) % order.length]!);
}

function goto(s: State, index: number): Result {
  if (index < 0 || index >= s.ids.length || index === s.index) return done(s);
  return done({ ...s, index, follow: index === s.ids.length - 1, notice: null }, { type: "load", id: s.ids[index]! });
}

type HistoryMode = Extract<Mode, { kind: "history" }>;

function listAt(s: State, cursor: number, top: number): State {
  const n = s.ids.length;
  const at = Math.max(0, Math.min(cursor, n - 1));
  const row = listRow(s, at);
  const h = viewHeight(s);
  const shown = Math.max(row - h + 1, Math.min(top, row));
  return { ...s, mode: { kind: "history", cursor: at, top: Math.max(0, Math.min(shown, n - h)) } };
}

const summarizeUnknown = (s: State, ids: DocId[]): Effect[] => {
  const unknown = ids.filter((id) => !s.summaries[id]);
  return unknown.length ? [{ type: "summarize", ids: unknown }] : [];
};

function openHistory(s: State): Result {
  if (!s.ids.length) return done({ ...s, notice: "no docs yet" });
  return done(listAt(s, s.index, 0), ...summarizeUnknown(s, s.ids));
}

function historyKey(s: State, mode: HistoryMode, key: Key): Result {
  const move = (n: number) => done(listAt(s, mode.cursor + n, mode.top));
  const page = viewHeight(s) - 1;
  const ch = key.name === "char" ? key.ch : null;
  if (key.name === "ctrl-c" || ch === "q") return done(s, { type: "quit" });
  if (key.name === "down" || ch === "j") return move(-1);
  if (key.name === "up" || ch === "k") return move(1);
  if (key.name === "pagedown") return move(-page);
  if (key.name === "pageup") return move(page);
  if (key.name === "home" || ch === "g") return move(Infinity);
  if (key.name === "end" || ch === "G") return move(-Infinity);
  if (key.name === "enter") return goto({ ...s, mode: IDLE }, mode.cursor);
  if (key.name === "escape" || ch === "h") return done({ ...s, mode: IDLE });
  if (ch === "[" || ch === "]" || ch === "s") return browseKey({ ...s, mode: IDLE }, key);
  return done(s);
}

function historyMouse(s: State, mode: HistoryMode, m: Mouse): Result {
  if (m.kind === "wheel") return done(listAt(s, mode.cursor - m.dy * WHEEL_LINES, mode.top));
  if (m.kind !== "press") return done(s);
  const hit = hitAt(frame(s), m.x, m.y);
  const closed = { ...s, mode: IDLE };
  if (m.button !== "left" || !hit || (hit.kind === "footer" && hit.action === "history")) return done(closed);
  return click(closed, hit, m.x);
}

type SearchMode = Extract<Mode, { kind: "search" }>;

function revealMatch(s: State, at: number): State {
  const m = matches(s)[at];
  if (!m) return s;
  const row = display(s).rowOfLine[m.line]!;
  return revealRows(s, row, row + 1);
}

function setQuery(s: State, mode: SearchMode, editor: Editor): Result {
  if (editor.text === mode.editor.text) return done({ ...s, mode: { ...mode, editor } });
  return done(revealMatch({ ...s, mode: { ...mode, editor, at: 0 } }, 0));
}

function searchKey(s: State, mode: SearchMode, key: Key): Result {
  switch (key.name) {
    case "enter":
      return done({ ...s, mode: mode.editor.text ? { ...mode, typing: false } : IDLE });
    case "escape":
    case "ctrl-c":
      return done({ ...s, mode: IDLE });
    case "tab":
    case "backtab":
      return browseKey({ ...s, mode: { ...mode, typing: false } }, key);
  }
  const editor = editKey(mode.editor, key, false, s.cols);
  return editor ? setQuery(s, mode, editor) : done(s);
}

function step(s: State, mode: SearchMode, by: 1 | -1): Result {
  const n = matches(s).length;
  if (!n) return done({ ...s, notice: "no match" });
  const at = (Math.min(mode.at, n - 1) + by + n) % n;
  return done(revealMatch({ ...s, mode: { ...mode, at } }, at));
}

const multilineOf = (s: State, t: Target): boolean => {
  if (t.kind !== "input") return true;
  const a = view(s)?.focusables.find((f) => f.id === t.id);
  return !!a && !!registry[a.kind]?.field?.(a.props).multiline;
};

/** Give a field the keyboard, creating its draft from `text` if it has none. An answered Input starts from its answer. */
function open(
  s: State,
  target: Target,
  text = target.kind === "input" && isField(s, target.id) ? ((s.local[target.id] as FieldState | undefined)?.sent ?? "") : "",
): State {
  const key = fieldKey(target);
  const drafts = s.drafts[key] ? s.drafts : { ...s.drafts, [key]: { target, editor: { text, cursor: text.length } } };
  const focus = target.kind === "ask" || target.id === "root" ? s.focus : target.id;
  return reveal(clampScroll({ ...s, drafts, active: key, focus, notice: null }));
}

function close(s: State, key: FieldKey): State {
  const { [key]: _, ...drafts } = s.drafts;
  return clampScroll({ ...s, drafts, active: s.active === key ? null : s.active });
}

function cancel(s: State, key: FieldKey): Result {
  return done({ ...close(s, key), notice: "cancelled" });
}

function submit(s: State, key: FieldKey): Result {
  const draft = s.drafts[key];
  const text = draft?.editor.text.trim();
  if (!s.doc) return done(s);
  if (draft?.target.kind === "input" && ownsField(s, draft.target.id))
    return interact(s, draft.target.id, (it, props, local, typed) => it.click(props, local, "send", typed)) ?? done({ ...s, notice: "nothing to send yet" });
  if (!draft || !text) return done({ ...s, notice: "nothing to send yet" });
  const target = draft.target;
  const docId = s.doc.id;
  const closed = close(s, key);
  switch (target.kind) {
    case "ask":
      return done({ ...closed, notice: "question sent" }, { type: "emit", feedback: { docId, kind: "ask", text } });
    case "comment":
      return done(
        { ...closed, commented: [...s.commented, target.id], notice: `comment sent on ${target.id}` },
        { type: "emit", feedback: { docId, statementId: target.id, kind: "comment", text } },
      );
    case "input":
      return done(clampScroll({ ...closed, local: { ...s.local, [target.id]: { sent: text } satisfies FieldState }, notice: `answer sent for ${target.id}` }), {
        type: "emit",
        feedback: { docId, statementId: target.id, kind: "input", text },
      });
  }
}

function setEditor(s: State, key: FieldKey, editor: Editor): State {
  const draft = s.drafts[key]!;
  return reveal({ ...s, drafts: { ...s.drafts, [key]: { ...draft, editor } } });
}

export function reduce(s: State, ev: Event): Result {
  switch (ev.type) {
    case "docs": {
      const ids = ev.ids;
      if (!ids.length) return done({ ...s, ids, index: -1, doc: null, ...FRESH });
      const current = s.doc ? ids.indexOf(s.doc.id) : -1;
      const hold = Object.keys(s.drafts).length > 0 || s.mode.kind === "history" || (s.mode.kind === "search" && s.mode.typing);
      if ((s.follow && !hold) || current < 0) {
        const { [s.session]: draftDoc, ...draftDocOfSession } = s.draftDocOfSession;
        const withDraft = draftDoc ? ids.indexOf(draftDoc) : -1;
        const index = withDraft >= 0 ? withDraft : ids.length - 1;
        const next = { ...s, ids, index, follow: index === ids.length - 1, draftDocOfSession };
        return ids[index] === s.doc?.id ? done(next) : done(next, { type: "load", id: ids[index]! });
      }
      const newer = ids.length - 1 - current;
      const next = { ...s, ids, index: current, follow: newer === 0 && s.follow };
      if (s.mode.kind !== "history") return done(next);
      return done(listAt(next, s.mode.cursor, s.mode.top), ...summarizeUnknown(next, ids));
    }
    case "sessions": {
      const list = ev.list;
      const seen = s.seen ?? Object.fromEntries(list.map((x) => [x.name, x.latest]));
      const here = list.find((x) => x.name === s.session);
      const next = { ...s, sessions: list, seen: here ? { ...seen, [s.session]: here.latest } : seen };
      if (!s.pinned && !here && list.length) return switchTo(next, list[0]!.name);
      return done(next);
    }
    case "loaded": {
      if (s.ids[s.index] !== ev.doc.id) return done(s);
      if (s.doc?.id === ev.doc.id) {
        const r = replaceDoc(s, ev.doc);
        return done(r === s ? s : { ...r, summaries: { ...r.summaries, [ev.doc.id]: summarize(ev.doc) } });
      }
      const t = { ...s, summaries: { ...s.summaries, [ev.doc.id]: summarize(ev.doc) } };
      return done(clampScroll(enterDoc(keepDrafts(t), ev.doc)));
    }
    case "summaries":
      return done({ ...s, summaries: { ...s.summaries, ...Object.fromEntries(ev.docs.map((d) => [d.id, summarize(d)])) } });
    case "resize": {
      const t = clampScroll({ ...s, cols: ev.cols, rows: ev.rows, selection: null });
      return done(t.mode.kind === "history" ? listAt(t, t.mode.cursor, t.mode.top) : reveal(t));
    }
    case "key": {
      const t = s.selection ? { ...s, selection: null } : s;
      if (t.active && t.drafts[t.active]) return fieldKeyPress(t, t.active, ev.key);
      if (t.mode.kind === "search" && t.mode.typing) return searchKey(t, t.mode, ev.key);
      if (t.mode.kind === "history") return historyKey(t, t.mode, ev.key);
      return browseKey(t, ev.key);
    }
    case "paste":
      if (s.mode.kind === "history") return done(s);
      if (s.mode.kind === "search" && s.mode.typing) return setQuery(s, s.mode, insert(s.mode.editor, ev.text, false));
      return paste(s.selection ? { ...s, selection: null } : s, ev.text);
    case "mouse":
      return mouse(s, ev.mouse);
  }
}

function fieldKeyPress(s: State, key: FieldKey, k: Key): Result {
  const draft = s.drafts[key]!;
  switch (k.name) {
    case "enter":
      return submit(s, key);
    case "escape":
    case "ctrl-c":
      return cancel(s, key);
    case "tab":
    case "backtab":
      return browseKey({ ...s, active: null }, k);
  }
  const next = editKey(draft.editor, k, multilineOf(s, draft.target), contentWidth(s) - 4);
  return done(next ? setEditor(s, key, next) : s);
}

function paste(s: State, text: string): Result {
  let t = s;
  if (!t.active) {
    const a = view(t)?.focusables.find((f) => f.id === t.focus);
    if (!a || !registry[a.kind]?.field) return done({ ...t, notice: "click a field, then paste" });
    t = open(t, { kind: "input", id: a.id });
  }
  const draft = t.drafts[t.active!]!;
  return done(setEditor(t, t.active!, insert(draft.editor, text, multilineOf(t, draft.target))));
}

/**
 * A component's own reaction to a key or click: new local state, maybe feedback, and maybe its own field opened or
 * closed. Null when it does not handle it.
 */
function interact(
  s: State,
  id: StatementId,
  step: (it: Interactive<unknown>, props: Record<string, unknown>, local: unknown, typed: string | null) => Step<unknown>,
): Result | null {
  const a = view(s)?.focusables.find((f) => f.id === id);
  const it = a && registry[a.kind]?.interactive;
  if (!a || !it || !s.doc) return null;
  const target: Target = { kind: "input", id };
  const r = step(it, a.props, s.local[id] ?? it.init(a.props), s.drafts[fieldKey(target)]?.editor.text.trim() ?? null);
  if (!r) return null;
  let next: State = { ...s, local: { ...s.local, [id]: r.state } };
  if (r.field === "close") next = close(next, fieldKey(target));
  else if (r.field) next = open(next, target, r.field.open);
  if (!r.emit) return done(next);
  return done({ ...next, notice: `sent ${r.emit.value.join(", ")}` }, { type: "emit", feedback: { docId: s.doc.id, statementId: id, ...r.emit } });
}

/** Whether the statement is an interactive component whose text field it opens itself, like Choice's other option. */
function ownsField(s: State, id: StatementId) {
  const a = view(s)?.focusables.find((f) => f.id === id);
  return !!a && !!registry[a.kind]?.interactive?.field;
}

function isField(s: State, id: StatementId | null) {
  const a = id && view(s)?.focusables.find((f) => f.id === id);
  return !!a && !!registry[a.kind]?.field;
}

function browseKey(s0: State, key: Key): Result {
  const s = { ...s0, notice: null };
  const v = view(s);
  if (s.focus) {
    const r = interact(s, s.focus, (it, props, local, typed) => it.key(props, local, key, typed));
    if (r) return r;
    if (key.name === "enter" && isField(s, s.focus)) return done(open(s, { kind: "input", id: s.focus }));
    // Enter is the key path of a component's [Send]; a component that declines it has nothing to send.
    if (key.name === "enter" && ownsField(s, s.focus)) return done({ ...s, notice: "nothing to send yet" });
  }
  const h = viewHeight(s);
  const scrollBy = (n: number) => done(clampScroll({ ...s, scroll: s.scroll + n }));
  const ch = key.name === "char" ? key.ch : null;
  if (key.name === "ctrl-c" || ch === "q") return done(s, { type: "quit" });
  if (key.name === "down" || ch === "j") return scrollBy(1);
  if (key.name === "up" || ch === "k") return scrollBy(-1);
  if (key.name === "pagedown" || ch === " " || ch === "f") return scrollBy(h - 1);
  if (key.name === "pageup" || ch === "b") return scrollBy(-(h - 1));
  if (key.name === "home" || ch === "g") return scrollBy(-Infinity);
  if (key.name === "end" || ch === "G") return done(clampScroll({ ...s, scroll: Number.MAX_SAFE_INTEGER }));
  if (ch === "[") return goto(s, s.index - 1);
  if (ch === "]") return goto(s, s.index + 1);
  if (key.name === "escape") return done({ ...s, focus: null, mode: IDLE });
  if (key.name === "tab" || key.name === "backtab") {
    const fs = v?.focusables ?? [];
    if (!fs.length) return done(s);
    const i = fs.findIndex((f) => f.id === s.focus);
    const step = key.name === "tab" ? 1 : -1;
    const next = i < 0 ? (step > 0 ? 0 : fs.length - 1) : (i + step + fs.length) % fs.length;
    return done(reveal({ ...s, focus: fs[next]!.id }));
  }
  if (ch === "s") return nextSession(s);
  if (ch === "h") return openHistory(s);
  if (ch === "/" && s.doc)
    return done({ ...s, mode: s.mode.kind === "search" ? { ...s.mode, typing: true } : { kind: "search", editor: emptyEditor, typing: true, at: 0 } });
  if (ch === "n" || ch === "N") return s.mode.kind === "search" ? step(s, s.mode, ch === "n" ? 1 : -1) : done({ ...s, notice: "press / to search" });
  if (ch === "c" && s.doc) return done(open(s, { kind: "comment", id: s.focus ?? ("root" as StatementId) }));
  if (ch === "a" && s.doc) return done(open(s, { kind: "ask" }));
  if (ch === "y") return copy(s, focusedText(s));
  return done(s);
}

function copy(s: State, text: string): Result {
  if (!text.trim()) return done({ ...s, notice: "nothing to copy" });
  const n = text.split("\n").length;
  return done({ ...s, notice: `copied ${n} line${n > 1 ? "s" : ""}` }, { type: "copy", text });
}

function click(s0: State, hit: Hit, x: number): Result {
  const s = { ...s0, notice: null };
  switch (hit.kind) {
    case "footer":
      switch (hit.action) {
        case "back":
          return goto({ ...s, active: null }, s.index - 1);
        case "forward":
          return goto({ ...s, active: null }, s.index + 1);
        case "history":
          return openHistory({ ...s, active: null });
        case "ask":
          return s.doc ? done(open(s, { kind: "ask" })) : done(s);
        case "unfocus":
          return done({ ...s, focus: null, active: null });
        case "session":
          return nextSession({ ...s, active: null });
      }
    case "history":
      return goto(s, hit.index);
    case "comment":
      return done(open(s, { kind: "comment", id: hit.id }));
    case "field-button":
      return hit.what === "send" ? submit(s, hit.key) : cancel(s, hit.key);
    case "field": {
      const box = fields(s).find((b) => b.key === hit.key);
      if (!box) return done(s);
      const t = open(s, box.target);
      const editor = t.drafts[hit.key]!.editor;
      const layout = layoutEditor(editor, contentWidth(t) - 4);
      return done(setEditor(t, hit.key, { ...editor, cursor: offsetAt(layout, hit.row, x - GUTTER - FIELD_LEFT) }));
    }
    case "component": {
      // A click inside the component that owns the field being typed into leaves the keyboard on that field.
      const own = s.active === fieldKey({ kind: "input", id: hit.id });
      const blurred = { ...s, active: own ? s.active : null, focus: hit.id };
      if (hit.action === "edit" && isField(s, hit.id)) return done(open(blurred, { kind: "input", id: hit.id }));
      const r = interact(blurred, hit.id, (it, props, local, typed) => it.click(props, local, hit.action, typed));
      return r ?? done(hit.action === "send" ? { ...blurred, notice: "nothing to send yet" } : blurred);
    }
    case "block":
      if (hit.id && isField(s, hit.id) && (s.local[hit.id] as FieldState | undefined)?.sent == null) return done(open(s, { kind: "input", id: hit.id }));
      return done({ ...s, focus: hit.id, active: null });
  }
}

function mouse(s: State, m: Mouse): Result {
  if (s.mode.kind === "history") return historyMouse(s, s.mode, m);
  if (m.kind === "press" && s.mode.kind === "search" && s.mode.typing) {
    if (m.y !== 1 + viewHeight(s)) return mouse({ ...s, mode: { ...s.mode, typing: false } }, m);
    const { editor } = s.mode;
    const cursor = offsetAt(layoutEditor(editor, Infinity), 0, queryField(s, editor).start + m.x - strWidth(PROMPT));
    return done({ ...s, mode: { ...s.mode, editor: { ...editor, cursor } } });
  }
  if (m.kind === "wheel") return done(clampScroll({ ...s, scroll: s.scroll + m.dy * WHEEL_LINES }));
  if (m.kind === "drag") {
    const head = m.button === "left" && s.selection?.live ? pointAt(s, m.x, m.y) : null;
    return done(head ? { ...s, selection: { ...s.selection!, head } } : s);
  }
  if (m.kind === "release") {
    const sel = s.selection;
    if (!sel?.live) return done(s);
    if (empty(sel)) return done({ ...s, selection: null });
    const kept = { ...s, selection: { ...sel, live: false } };
    return copy(kept, selectedText(kept));
  }
  const hit = hitAt(frame(s), m.x, m.y);
  if (m.kind === "move") {
    const hover = blockOf(hit);
    return done(hover === s.hover ? s : { ...s, hover });
  }
  const p = m.button === "left" ? pointAt(s, m.x, m.y) : null;
  const t = { ...s, selection: p && { anchor: p, head: p, live: true } };
  if (m.button !== "left" || !hit) return done(t);
  return click(t, hit, m.x);
}
