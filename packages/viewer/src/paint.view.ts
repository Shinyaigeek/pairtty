import type { Frame } from "./frame.view.ts";

export type Painted = Pick<Frame, "lines" | "cursor"> & { cols: number };

// Synchronized output (mode 2026): the terminal shows the rows of one paint together.
const BEGIN = "\x1b[?2026h\x1b[?25l";
const END = "\x1b[?2026l";

const caret = (c: Painted["cursor"]) => (c ? `\x1b[${c.row + 1};${c.col + 1}H\x1b[?25h` : "\x1b[?25l");
const sameCaret = (a: Painted["cursor"], b: Painted["cursor"]) => a?.row === b?.row && a?.col === b?.col;

// Every frame line fills its row, so a row can be rewritten alone. A row starts from a reset because in a whole paint the row above ends on one.
const row = (i: number, line: string) => `\x1b[${i + 1};1H\x1b[0m${line}`;

export const changedRows = (before: Painted, next: Painted): number[] => next.lines.flatMap((line, i) => (line === before.lines[i] ? [] : [i]));

const sameGrid = (before: Painted, next: Painted) => before.cols === next.cols && before.lines.length === next.lines.length;

export function paint(before: Painted | null, next: Painted): string {
  if (!before || !sameGrid(before, next)) return `${BEGIN}\x1b[H${next.lines.join("\r\n")}${caret(next.cursor)}${END}`;
  const rows = changedRows(before, next);
  if (!rows.length && sameCaret(before.cursor, next.cursor)) return "";
  return BEGIN + rows.map((i) => row(i, next.lines[i]!)).join("") + caret(next.cursor) + END;
}
