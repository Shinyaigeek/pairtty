import { Box, Text } from "ink";
import type { Line } from "../text/span.model.ts";
import { lineWidth, plain } from "../text/span.model.ts";
import { useRenderOpts, useWidth } from "../context.view.tsx";
import { color } from "../palette.model.ts";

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
