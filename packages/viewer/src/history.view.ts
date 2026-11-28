import { span } from "@pairtty/ui/text/span.model";
import { truncate } from "@pairtty/ui/text/width.model";
import type { Doc } from "@pairtty/store/doc/doc.model";
import { lineToAnsi, sgr } from "./ansi.view.ts";
import type { Region } from "./frame.view.ts";
import type { DocSummary, Mode, State } from "./state/state.usecase.ts";
import { contentWidth, viewHeight } from "./doc.view.ts";

const oneLine = (t: string) =>
  t
    .replace(/[\x00-\x1f\x7f-\x9f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function summarize(doc: Doc): DocSummary {
  const literal = /"((?:[^"\\]|\\.)*)"/.exec(doc.source)?.[1];
  return { title: oneLine(doc.title ?? "") || oneLine(literal ?? "") || "untitled", createdAt: doc.createdAt };
}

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
