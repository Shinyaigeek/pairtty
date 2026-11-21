import { charWidth, sliceCells, strWidth } from "@pairtty/ui/text/width";
import { invert } from "./ansi.ts";
import type { Editor } from "./editor.ts";
import type { State } from "./state.ts";
import { view, type View } from "./view.ts";

export type Match = { line: number; from: number; to: number };

// A fold that changes the number of code points (İ → i̇) keeps the original, so a match never shifts cell offsets.
const fold = (cp: string) => {
  const lower = cp.toLowerCase();
  return [...lower].length === 1 ? lower : cp;
};

export function findMatches(lines: string[], query: string): Match[] {
  const q = [...query].map(fold);
  if (!q.length) return [];
  const out: Match[] = [];
  lines.forEach((line, i) => {
    const cps = [...line.replace(/\x1b\[[0-9;]*m/g, "")];
    const text = cps.map(fold);
    const col = [0];
    for (const cp of cps) col.push(col.at(-1)! + charWidth(cp));
    for (let at = 0; at + q.length <= text.length;) {
      if (q.every((c, k) => text[at + k] === c)) {
        out.push({ line: i, from: col[at]!, to: col[at + q.length]! });
        at += q.length;
      } else at++;
    }
  });
  return out;
}

export const PROMPT = " /";

/** The query as the one-line footer field shows it: the cells that fit between the prompt and the counter, slid so the caret stays in view. */
export function queryField(s: State, editor: Editor): { text: string; caret: number; start: number } {
  const room = Math.max(1, s.cols - strWidth(PROMPT) - 2 - strWidth(counter(s)));
  const col = strWidth(editor.text.slice(0, editor.cursor));
  const start = Math.max(0, col - room + 1);
  return { text: sliceCells(editor.text, start, start + room), caret: col - start, start };
}

let memo: { view: View; query: string; matches: Match[] } | null = null;

export function matches(s: State): Match[] {
  const v = view(s);
  if (s.mode.kind !== "search" || !v) return [];
  const query = s.mode.editor.text;
  if (memo?.view !== v || memo.query !== query) memo = { view: v, query, matches: findMatches(v.layout.lines, query) };
  return memo.matches;
}

export function currentMatch(s: State): number | null {
  const n = matches(s).length;
  return s.mode.kind === "search" && n ? Math.min(s.mode.at, n - 1) : null;
}

export type Range = { from: number; to: number; current: boolean };

export function highlightLine(line: string, ranges: Range[], width: number): string {
  return [...ranges].sort((a, b) => a.from - b.from).reduce((l, r) => invert(l, r.from, r.to, width, r.current), line);
}

export function counter(s: State): string {
  if (s.mode.kind !== "search" || !s.mode.editor.text) return "";
  const at = currentMatch(s);
  return at === null ? "no match" : `match ${at + 1}/${matches(s).length}`;
}
