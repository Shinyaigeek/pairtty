import { expect, test } from "bun:test";
import { THEMES, type Theme } from "../src/ink/lines.tsx";

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

// The extremes of the backgrounds each theme is meant for: black and Tokyo Night, white and Tokyo Night Day.
const CANVAS: Record<Theme, string[]> = { dark: ["#000000", "#1a1b26"], light: ["#ffffff", "#e1e2e7"] };
const TEXT = ["accent", "muted", "code", "edge", "label", "green", "red", "yellow", "blue", "cyan", "magenta", "fg"] as const;
// Text drawn on a palette background: the header and footer bar, and Diff's added and removed lines.
const ON_BG = [
  ["accent", "barBg"],
  ["muted", "barBg"],
  ["yellow", "barBg"],
  ["green", "addBg"],
  ["red", "delBg"],
] as const;

for (const [name, p] of Object.entries(THEMES) as [Theme, (typeof THEMES)[Theme]][]) {
  test(`${name}: every text colour reaches 4.5:1 on the background the theme is for`, () => {
    const low = TEXT.flatMap((t) => CANVAS[name].map((bg) => [t, bg, contrast(p[t], bg)] as const)).filter(([, , c]) => c < 4.5);
    expect(low).toEqual([]);
  });

  test(`${name}: borders reach 2.5:1 on the background the theme is for`, () => {
    for (const bg of CANVAS[name]) expect(contrast(p.border, bg)).toBeGreaterThanOrEqual(2.5);
  });

  test(`${name}: text on the bar and on Diff lines reaches 4.5:1`, () => {
    const low = ON_BG.map(([fg, bg]) => [fg, bg, contrast(p[fg], p[bg])] as const).filter(([, , c]) => c < 4.5);
    expect(low).toEqual([]);
  });
}
