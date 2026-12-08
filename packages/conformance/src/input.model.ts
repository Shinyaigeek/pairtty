export const ENTER = "\r";
export const TAB = "\t";
export const CLEAR_DRAFT = "\x15";

const sgr = (x: number, y: number, final: "M" | "m") => `\x1b[<0;${x + 1};${y + 1}${final}`;

export const leftClick = (x: number, y: number) => sgr(x, y, "M") + sgr(x, y, "m");

export const paste = (text: string) => `\x1b[200~${text}\x1b[201~`;
