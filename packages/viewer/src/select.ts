import { plain } from "@pairtty/ui/text/span";
import { sliceCells } from "@pairtty/ui/text/width";
import type { State } from "./state.ts";
import { contentWidth, display, GUTTER, view, viewHeight, type DisplayRow } from "./view.ts";

export type Point = { row: number; col: number };
export type Selection = { anchor: Point; head: Point; live: boolean };

const stripSgr = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

export function pointAt(s: State, x: number, y: number): Point | null {
  const rows = display(s).rows.length;
  if (!rows || y < 1 || y > viewHeight(s)) return null;
  return { row: Math.min(s.scroll + y - 1, rows - 1), col: Math.max(0, Math.min(x - GUTTER, contentWidth(s) - 1)) };
}

export const empty = (sel: Selection) => sel.anchor.row === sel.head.row && sel.anchor.col === sel.head.col;

export function range(sel: Selection): { from: Point; to: Point } {
  const { anchor: a, head: h } = sel;
  return a.row < h.row || (a.row === h.row && a.col <= h.col) ? { from: a, to: h } : { from: h, to: a };
}

// The end cell is inclusive, as in a terminal.
export function cellsOf(sel: Selection, row: number, width: number): [number, number] | null {
  const { from, to } = range(sel);
  if (empty(sel) || row < from.row || row > to.row) return null;
  return [row === from.row ? from.col : 0, row === to.row ? to.col + 1 : width];
}

function rowText(s: State, r: DisplayRow): string {
  return r.kind === "doc" ? stripSgr(view(s)!.layout.lines[r.line]!) : plain(r.box.lines[r.row]!);
}

export function selectedText(s: State): string {
  const sel = s.selection;
  if (!sel) return "";
  const rows = display(s).rows;
  const { from, to } = range(sel);
  const out: string[] = [];
  for (let row = from.row; row <= to.row; row++) {
    const [a, b] = cellsOf(sel, row, Infinity) ?? [0, 0];
    out.push(sliceCells(rowText(s, rows[row]!), a, b).trimEnd());
  }
  return out.join("\n");
}

export function focusedText(s: State): string {
  const v = view(s);
  if (!v) return "";
  const f = v.focusables.find((x) => x.id === s.focus);
  const lines = f ? v.layout.lines.slice(f.start, f.end) : v.layout.lines;
  return lines.map((l) => sliceCells(stripSgr(l), f?.left ?? 0, f?.right ?? Infinity).trimEnd()).join("\n");
}
