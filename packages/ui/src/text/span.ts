import { charWidth, strWidth } from "./width.ts";

/** A styled run of text. Colours are palette tokens (see `src/ink/lines.tsx`) or #rrggbb. */
export type Span = {
  text: string;
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
};
export type Line = Span[];
type Style = Omit<Span, "text">;

export const span = (text: string, style: Style = {}): Span => ({ text, ...style });
export const lineWidth = (line: Line): number => line.reduce((w, s) => w + strWidth(s.text), 0);
export const plain = (line: Line): string => line.map((s) => s.text).join("");

export function padLine(line: Line, width: number): Line {
  const w = lineWidth(line);
  return w >= width ? line : [...line, span(" ".repeat(width - w))];
}

/** Cut a line to `width` cells. A wide char that would straddle the edge becomes a space. */
export function clipLine(line: Line, width: number): Line {
  const out: Line = [];
  let w = 0;
  for (const s of line) {
    const sw = strWidth(s.text);
    if (w + sw <= width) {
      out.push(s);
      w += sw;
      continue;
    }
    let text = "";
    for (const ch of s.text) {
      const cw = charWidth(ch);
      if (w + cw > width) {
        if (w < width) {
          text += " ";
          w++;
        }
        break;
      }
      text += ch;
      w += cw;
    }
    if (text) out.push({ ...s, text });
    break;
  }
  return out;
}
