import { Box, Text } from "ink";
import type { Line } from "../text/span.ts";
import { lineWidth, plain } from "../text/span.ts";
import { useRenderOpts, useWidth } from "../context.tsx";

const DARK = {
  accent: "#7aa2f7",
  muted: "#8b91a8",
  border: "#565f7d",
  code: "#e0af68",
  edge: "#7dcfff",
  label: "#bb9af7",
  green: "#9ece6a",
  red: "#f7768e",
  yellow: "#e0af68",
  blue: "#7aa2f7",
  cyan: "#7dcfff",
  magenta: "#bb9af7",
  addBg: "#203026",
  delBg: "#382028",
  barBg: "#24283b",
  fg: "#c0caf5",
};

const LIGHT: Record<keyof typeof DARK, string> = {
  accent: "#2959aa",
  muted: "#565c75",
  border: "#7d839a",
  code: "#7a5000",
  edge: "#00627f",
  label: "#7847bd",
  green: "#2f6a28",
  red: "#b02a42",
  yellow: "#7a5000",
  blue: "#2959aa",
  cyan: "#00627f",
  magenta: "#7d38b3",
  addBg: "#e2f3df",
  delBg: "#fbe3e6",
  barBg: "#dde0ea",
  fg: "#343b58",
};

/** The palette for each terminal background, with the same tokens. */
export const THEMES = { dark: DARK, light: LIGHT };
export type Theme = keyof typeof THEMES;

/** Colour tokens used by components, as truecolor hex for Ink. Dark until the viewer calls `setTheme` once at startup. */
export const PALETTE: Record<string, string> = { ...DARK };
export const setTheme = (theme: Theme) => Object.assign(PALETTE, THEMES[theme]);
export const color = (c: string | undefined) => (c ? (PALETTE[c] ?? c) : undefined);

/** Draw pre-laid-out text lines (the pure renderers in src/text/) as Ink text, one row per line. */
export function Lines({ lines }: { lines: Line[] }) {
  const width = useWidth();
  const opts = useRenderOpts();
  for (const l of lines) if (lineWidth(l) > width) opts.onOverflow?.(plain(l), width);
  return (
    <Box flexDirection="column" width={width}>
      {lines.map((l, i) => (
        <Text key={i} wrap="truncate">
          {l.length ? l.map((s, k) => <Spn key={k} s={s} />) : " "}
        </Text>
      ))}
    </Box>
  );
}

export function Spn({ s }: { s: Line[number] }) {
  return (
    <Text color={color(s.fg)} backgroundColor={color(s.bg)} bold={s.bold} dimColor={s.dim} italic={s.italic} underline={s.underline}>
      {s.text}
    </Text>
  );
}
