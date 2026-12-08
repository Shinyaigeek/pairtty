const WHOLE = "\x1b[H";
const ROW = /\x1b\[(\d+);1H\x1b\[0m/;
const CARET = /(\x1b\[\d+;\d+H\x1b\[\?25h|\x1b\[\?25l)\x1b\[\?2026l$/;

export function shownAfter(rows: string[], bytes: string): string[] {
  const from = bytes.indexOf("\x1b[?2026h");
  if (from < 0) return rows;
  const paint = bytes.slice(from).replace(CARET, "");
  const home = paint.indexOf(WHOLE);
  if (home >= 0) return paint.slice(home + WHOLE.length).split("\r\n");
  const next = [...rows];
  paint.split(ROW).forEach((part, i, parts) => i % 2 && (next[Number(part) - 1] = parts[i + 1]!));
  return next;
}
