import { charWidth, strWidth } from "@pairtty/ui/text/width";
import { invert } from "./ansi.ts";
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
const COUNTER_ROOM = 1 + "match 999/999".length;
export const queryWidth = (s: State) => s.cols - strWidth(PROMPT) - COUNTER_ROOM;

let memo: { view: View; query: string; matches: Match[] } | null = null;

export function matches(s: State): Match[] {
  const v = view(s);
  if (s.mode.kind !== "search" || !v) return [];
  const query = s.mode.editor.text;
  if (memo?.view !== v || memo.query !== query) memo = { view: v, query, matches: findMatches(v.layout.lines, query) };
  return memo.matches;
}

export function highlightLine(line: string, ranges: [number, number][], width: number): string {
  return [...ranges].sort((a, b) => a[0] - b[0]).reduce((l, [from, to]) => invert(l, from, to, width), line);
}

export function counter(s: State): string {
  if (s.mode.kind !== "search" || !s.mode.editor.text) return "";
  const n = matches(s).length;
  return n ? `match ${Math.min(s.mode.at, n - 1) + 1}/${n}` : "no match";
}
