import { strWidth } from "@pairtty/ui/text/width";
import type { Key } from "@pairtty/ui/library";

/** A text field's content and caret. `cursor` is a UTF-16 offset that always sits on a grapheme boundary. */
export type Editor = { text: string; cursor: number };

export const emptyEditor: Editor = { text: "", cursor: 0 };

const segmenter = new Intl.Segmenter();
const graphemes = (s: string) => [...segmenter.segment(s)].map((g) => g.segment);
const cells = (g: string) => (g === "\n" ? 0 : Math.min(2, strWidth(g)));
/** Cell width as the field draws it: each grapheme 1 or 2 cells, so a ZWJ emoji is one wide char. */
export const fieldWidth = (s: string) => graphemes(s).reduce((w, g) => w + cells(g), 0);

const prevBoundary = (text: string, at: number) => {
  let last = 0;
  for (const g of segmenter.segment(text)) {
    if (g.index >= at) break;
    last = g.index;
  }
  return last;
};
const nextBoundary = (text: string, at: number) => {
  for (const g of segmenter.segment(text)) if (g.index >= at) return g.index + g.segment.length;
  return text.length;
};

const splice = (e: Editor, from: number, to: number, ins = ""): Editor => ({
  text: e.text.slice(0, from) + ins + e.text.slice(to),
  cursor: from + ins.length,
});

/** Insert typed or pasted text. Control characters are dropped; newlines survive only in a multiline field. */
export function insert(e: Editor, s: string, multiline: boolean): Editor {
  const clean = s
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    .replace(/\n/g, multiline ? "\n" : " ")
    .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, "");
  return clean ? splice(e, e.cursor, e.cursor, clean) : e;
}

const lineStart = (e: Editor) => e.text.lastIndexOf("\n", e.cursor - 1) + 1;
const lineEnd = (e: Editor) => {
  const n = e.text.indexOf("\n", e.cursor);
  return n < 0 ? e.text.length : n;
};

/** Apply an editing key. Returns null for keys an editor does not handle (Enter, Esc, Tab), so the caller decides. */
export function editKey(e: Editor, key: Key, multiline: boolean, width: number): Editor | null {
  switch (key.name) {
    case "char":
      return insert(e, key.ch, multiline);
    case "newline":
      return multiline ? insert(e, "\n", true) : e;
    case "backspace":
      return e.cursor === 0 ? e : splice(e, prevBoundary(e.text, e.cursor), e.cursor);
    case "delete":
      return e.cursor === e.text.length ? e : splice(e, e.cursor, nextBoundary(e.text, e.cursor));
    case "left":
      return { ...e, cursor: prevBoundary(e.text, e.cursor) };
    case "right":
      return { ...e, cursor: nextBoundary(e.text, e.cursor) };
    case "home":
    case "ctrl-a":
      return { ...e, cursor: lineStart(e) };
    case "end":
    case "ctrl-e":
      return { ...e, cursor: lineEnd(e) };
    case "ctrl-u":
      return splice(e, lineStart(e), e.cursor);
    case "ctrl-k":
      return splice(e, e.cursor, lineEnd(e));
    case "ctrl-w": {
      const before = e.text.slice(0, e.cursor);
      const m = /\S*\s*$/u.exec(before)!;
      return splice(e, e.cursor - m[0].length, e.cursor);
    }
    case "up":
    case "down": {
      const l = layoutEditor(e, width);
      const row = l.cursor.row + (key.name === "up" ? -1 : 1);
      if (row < 0 || row >= l.rows.length) return e;
      return { ...e, cursor: offsetAt(l, row, l.cursor.col) };
    }
    default:
      return null;
  }
}

/** One visual row of a field: its text and the offsets it covers (a newline belongs to no row). */
export type EditorRow = { text: string; start: number; end: number };
export type EditorLayout = { rows: EditorRow[]; cursor: { row: number; col: number } };

/**
 * Wrap the text into rows of at most `width` cells, breaking between any two graphemes, and place
 * the caret. Wide characters take two cells. A caret that would sit past the last cell of a full
 * row moves to the start of the next one, adding an empty row if needed.
 */
export function layoutEditor(e: Editor, width: number): EditorLayout {
  const w = Math.max(1, width);
  const rows: EditorRow[] = [];
  let cur: EditorRow = { text: "", start: 0, end: 0 };
  let used = 0;
  let at = 0;
  for (const g of graphemes(e.text)) {
    if (g === "\n") {
      rows.push(cur);
      at += 1;
      cur = { text: "", start: at, end: at };
      used = 0;
      continue;
    }
    const cw = cells(g);
    if (used + cw > w) {
      rows.push(cur);
      cur = { text: "", start: at, end: at };
      used = 0;
    }
    cur.text += g;
    used += cw;
    at += g.length;
    cur.end = at;
  }
  rows.push(cur);
  let row = rows.findIndex((r, i) => e.cursor >= r.start && e.cursor <= r.end && !(e.cursor === r.end && rows[i + 1]?.start === r.end));
  if (row < 0) row = rows.length - 1;
  const r = rows[row]!;
  let col = fieldWidth(e.text.slice(r.start, e.cursor));
  if (col >= w) {
    row++;
    col = 0;
    if (row === rows.length) rows.push({ text: "", start: e.text.length, end: e.text.length });
  }
  return { rows, cursor: { row, col } };
}

/** The offset at a cell of a laid-out field, for clicks and up/down. A click on the right half of a wide char lands after it. */
export function offsetAt(l: EditorLayout, row: number, col: number): number {
  const r = l.rows[Math.max(0, Math.min(row, l.rows.length - 1))]!;
  let at = r.start;
  let used = 0;
  for (const g of graphemes(r.text)) {
    const cw = cells(g);
    if (col <= used) return at;
    used += cw;
    at += g.length;
  }
  return r.end;
}
