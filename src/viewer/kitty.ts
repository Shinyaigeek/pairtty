import { readFileSync } from "node:fs";

/**
 * Row/column diacritics from the kitty graphics protocol spec (rowcolumn-diacritics.txt).
 * Index i encodes row or column i of a unicode placeholder cell.
 */
const DIACRITICS = [
  0x0305, 0x030d, 0x030e, 0x0310, 0x0312, 0x033d, 0x033e, 0x033f, 0x0346, 0x034a, 0x034b, 0x034c,
  0x0350, 0x0351, 0x0352, 0x0357, 0x035b, 0x0363, 0x0364, 0x0365, 0x0366, 0x0367, 0x0368, 0x0369,
  0x036a, 0x036b, 0x036c, 0x036d, 0x036e, 0x036f, 0x0483, 0x0484, 0x0485, 0x0486, 0x0487, 0x0592,
  0x0593, 0x0594, 0x0595, 0x0597, 0x0598, 0x0599, 0x059c, 0x059d, 0x059e, 0x059f, 0x05a0, 0x05a1,
  0x05a8, 0x05a9, 0x05ab, 0x05ac, 0x05af, 0x05c4, 0x0610, 0x0611, 0x0612, 0x0613, 0x0614, 0x0615,
  0x0616, 0x0617, 0x0657, 0x0658, 0x0659, 0x065a, 0x065b, 0x065d, 0x065e, 0x06d6, 0x06d7, 0x06d8,
];
export const MAX_IMAGE_ROWS = DIACRITICS.length;
const PLACEHOLDER = "\u{10EEEE}";

/** Stable 24-bit image id for a path at a given cell size (the id doubles as the placeholder fg colour). */
export function imageId(path: string, cols: number, rows: number): number {
  let h = 2166136261;
  for (const ch of `${path}|${cols}x${rows}`) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return ((h >>> 0) % 0xfffffe) + 1;
}

const apc = (ctrl: string, payload = "") => `\x1b_G${ctrl}${payload ? ";" + payload : ""}\x1b\\`;

/** Transmit a PNG and create a virtual (placeholder) placement of cols×rows cells. */
export function transmit(id: number, path: string, cols: number, rows: number): string {
  const data = readFileSync(path).toString("base64");
  const chunks: string[] = [];
  for (let i = 0; i < data.length; i += 4096) chunks.push(data.slice(i, i + 4096));
  return chunks
    .map((c, i) => {
      const more = i < chunks.length - 1 ? 1 : 0;
      return apc(i === 0 ? `a=T,U=1,f=100,t=d,i=${id},c=${cols},r=${rows},q=2,m=${more}` : `m=${more}`, c);
    })
    .join("");
}

export const deleteImage = (id: number) => apc(`a=d,d=I,i=${id},q=2`);

/** One row of placeholder cells. Only the first cell carries the row/column diacritics. */
export function placeholderText(row: number, cols: number): string {
  return PLACEHOLDER + String.fromCodePoint(DIACRITICS[row]!) + String.fromCodePoint(DIACRITICS[0]!) + PLACEHOLDER.repeat(cols - 1);
}

/** The placeholder foreground colour that tells the terminal which image a cell belongs to. */
export const idColor = (id: number) => `#${id.toString(16).padStart(6, "0")}`;

/** Query support: send a 1x1 query image plus DA1, and see whether the terminal answers the query first. */
export const QUERY = apc("i=31,s=1,v=1,a=q,t=d,f=24", "AAAA") + "\x1b[c";
export const answersQuery = (response: string) => /\x1b_Gi=31;OK/.test(response);
