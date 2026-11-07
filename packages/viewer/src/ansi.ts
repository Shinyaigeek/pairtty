import { PALETTE } from "@pairtty/ui/ink/lines";
import type { Line } from "@pairtty/ui/text/span";

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const rgb = (c: string): [number, number, number] | null => {
  if (PALETTE[c]) return hex(PALETTE[c]!);
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c);
  return m ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)] : null;
};

export function sgr(fg?: string, bg?: string, flags: { bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean } = {}): string {
  const codes: (string | number)[] = [0];
  if (flags.bold) codes.push(1);
  if (flags.dim) codes.push(2);
  if (flags.italic) codes.push(3);
  if (flags.underline) codes.push(4);
  const f = fg && rgb(fg);
  if (f) codes.push(`38;2;${f.join(";")}`);
  const b = bg && rgb(bg);
  if (b) codes.push(`48;2;${b.join(";")}`);
  return `\x1b[${codes.join(";")}m`;
}

export function lineToAnsi(line: Line, bg?: string): string {
  return line.map((s) => sgr(s.fg, s.bg ?? bg, s) + s.text).join("") + "\x1b[0m";
}
