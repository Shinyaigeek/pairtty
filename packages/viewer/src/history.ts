import { span } from "@pairtty/ui/text/span";
import { truncate } from "@pairtty/ui/text/width";
import type { Doc } from "@pairtty/store/types";
import { lineToAnsi, sgr } from "./ansi.ts";
import type { Region } from "./frame.ts";
import type { DocSummary, Mode, State } from "./state.ts";
import { contentWidth, viewHeight } from "./view.ts";

// A title is agent text headed for one terminal row, so control bytes and line breaks become spaces.
const oneLine = (t: string) =>
  t
    .replace(/[\x00-\x1f\x7f-\x9f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function summarize(doc: Doc): DocSummary {
  const literal = /"((?:[^"\\]|\\.)*)"/.exec(doc.source)?.[1];
  return { title: oneLine(doc.title ?? "") || oneLine(literal ?? "") || "untitled", createdAt: doc.createdAt };
}

/** The list runs newest first, so this maps a doc index to its list row and a list row back to its doc index. */
export const listRow = (s: State, i: number) => s.ids.length - 1 - i;

const two = (n: number) => String(n).padStart(2, "0");

function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "--:--" : `${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function historyRows(s: State, mode: Extract<Mode, { kind: "history" }>): { lines: string[]; regions: Region[] } {
  const room = Math.max(1, contentWidth(s) - 9);
  const lines: string[] = [];
  const regions: Region[] = [];
  for (let r = 0; r < viewHeight(s); r++) {
    const i = listRow(s, mode.top + r);
    if (i < 0) {
      lines.push("\x1b[0m\x1b[K");
      continue;
    }
    const summary = s.summaries[s.ids[i]!];
    const here = i === mode.cursor;
    const text = summary ? `${clock(summary.createdAt)}  ${truncate(summary.title, room)}` : "--:--  …";
    const gutter = here ? sgr("accent") + "▌ " : "  ";
    const row = lineToAnsi([span(i === s.index ? "● " : "  ", { fg: "muted" }), span(text, here ? { fg: "accent", bold: true } : { fg: "fg" })]);
    lines.push(gutter + "\x1b[0m" + row + "\x1b[K");
    regions.push({ top: 1 + r, bottom: 2 + r, left: 0, right: s.cols, hit: { kind: "history", index: i } });
  }
  return { lines, regions };
}
