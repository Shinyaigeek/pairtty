import { PALETTE } from "@pairtty/ui/ink/lines";
import type { Line } from "@pairtty/ui/text/span";
import { charWidth } from "@pairtty/ui/text/width";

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

const SGR = /\x1b\[[0-9;]*m/y;

/**
 * Reverse video over content cells [from, to) of an ANSI line. Reverse is set again after each SGR inside the
 * range, since a reset there would cancel it. A line shorter than `to` is padded so the selection reads as a block.
 */
export function invert(line: string, from: number, to: number, width: number): string {
  let out = "";
  let col = 0;
  let on = false;
  for (let i = 0; i < line.length;) {
    SGR.lastIndex = i;
    const m = SGR.exec(line);
    if (m) {
      out += m[0] + (on ? "\x1b[7m" : "");
      i += m[0].length;
      continue;
    }
    const ch = String.fromCodePoint(line.codePointAt(i)!);
    const w = charWidth(ch);
    const want: boolean = w > 0 ? col >= from && col < to : on;
    if (want !== on) out += want ? "\x1b[7m" : "\x1b[27m";
    on = want;
    out += ch;
    col += w;
    i += ch.length;
  }
  const end = Math.min(to, width);
  if (col < end) {
    out += " ".repeat(Math.max(0, from - col)) + (on ? "" : "\x1b[7m") + " ".repeat(end - Math.max(col, from));
    on = true;
  }
  return on ? out + "\x1b[27m" : out;
}

export function lineToAnsi(line: Line, bg?: string): string {
  return line.map((s) => sgr(s.fg, s.bg ?? bg, s) + s.text).join("") + "\x1b[0m";
}
