import { defineComponent } from "@openuidev/react-lang";
import { Box, Text } from "ink";
import { z } from "zod";
import { useWidth, WithWidth } from "../context.view.tsx";
import { Para } from "../ink/inline.view.tsx";
import { color } from "../palette.model.ts";
import { Lines } from "../ink/lines.view.tsx";
import { pairtty } from "../library.model.ts";
import type { ListItem } from "../text/markdown.model.ts";
import { drawTable, drawTree, kvLines } from "../text/structured.model.ts";
import { strWidth, truncate } from "../text/width.model.ts";

const LINE = { topLeft: "", top: "", topRight: "", right: "", bottomRight: "", bottom: "", bottomLeft: "", left: "│" };

export const Table = pairtty(
  defineComponent({
    name: "Table",
    description: "Bordered table. Columns shrink and cells wrap to fit the pane; very narrow panes show one record per row.",
    props: z.object({
      columns: z.array(z.string()).min(1).describe("header labels"),
      rows: z.array(z.array(z.string())).describe("rows of cell text, one list per row"),
      title: z.string().optional().describe("caption above the table"),
    }),
    component: function Table({ props }) {
      return <Lines lines={drawTable(props, useWidth())} />;
    },
  }),
  { group: "structured", example: `root = Table(["Service", "p95", "Status"], [["api", "120ms", "ok"], ["worker", "2.4s", "**slow**"]], "Latency")` },
);

export function ListView({ items }: { items: ListItem[] }) {
  const width = useWidth();
  return (
    <Box flexDirection="column">
      {items.map(({ depth, text, number }, i) => {
        const marker = number === undefined ? ["• ", "◦ ", "▪ "][depth % 3]! : `${number}. `;
        const pad = "  ".repeat(depth);
        if (strWidth(pad + marker) >= width) return <Para key={i} text={text} />;
        return <Para key={i} text={text} prefix={[{ text: pad }, { text: marker, fg: "accent" }]} indent={[{ text: " ".repeat(strWidth(pad + marker)) }]} />;
      })}
    </Box>
  );
}

export const List = pairtty(
  defineComponent({
    name: "List",
    description: "Bulleted or numbered list. Two leading spaces nest an item one level.",
    props: z.object({
      items: z.array(z.string()).describe("item text (inline markup allowed); indent with two leading spaces per nesting level"),
      ordered: z.boolean().optional().describe("number the items (default false)"),
    }),
    component: ({ props }) => {
      const counters: number[] = [];
      const items = props.items.map((raw): ListItem => {
        const depth = Math.floor((raw.length - raw.trimStart().length) / 2);
        counters.length = depth + 1;
        counters[depth] = (counters[depth] ?? 0) + 1;
        return props.ordered ? { depth, text: raw.trim(), number: counters[depth] } : { depth, text: raw.trim() };
      });
      return <ListView items={items} />;
    },
  }),
  { group: "structured", example: `root = List(["Parse the program", "Render statements", "  measure width in cells", "Ship"])` },
);

export const KV = pairtty(
  defineComponent({
    name: "KV",
    description: "Aligned key/value list for facts, config or metadata.",
    props: z.object({ pairs: z.array(z.tuple([z.string(), z.string()])).describe("key/value pairs as [key, value]") }),
    component: function KV({ props }) {
      const width = useWidth();
      const pairs = props.pairs as [string, string][];
      const keyW = Math.min(Math.max(...pairs.map(([k]) => strWidth(k)), 1), Math.max(4, Math.floor(width / 3)));
      if (width - keyW - 2 < 6) return <Lines lines={kvLines(pairs, width)} />;
      return (
        <Box flexDirection="column">
          {pairs.map(([k, v], i) => (
            <Box key={i} gap={2}>
              <Box width={keyW} flexShrink={0}>
                <Text color={color("muted")} bold>
                  {truncate(k, keyW)}
                </Text>
              </Box>
              <WithWidth width={width - keyW - 2}>
                <Para text={v} />
              </WithWidth>
            </Box>
          ))}
        </Box>
      );
    },
  }),
  { group: "structured", example: `root = KV([["branch", "master"], ["commit", "a1b2c3d"], ["tests", "**42 passed**"], ["ｏｗｎｅｒ", "ops"]])` },
);

const STEP = {
  done: { icon: "✓", fg: "green" },
  doing: { icon: "◉", fg: "yellow" },
  todo: { icon: "○", fg: "muted" },
  failed: { icon: "✗", fg: "red" },
} as const;

export const Steps = pairtty(
  defineComponent({
    name: "Steps",
    description: "Progress checklist. Status is done, doing, todo or failed.",
    props: z.object({
      steps: z
        .array(z.tuple([z.string(), z.enum(["done", "doing", "todo", "failed"]), z.string().optional()]))
        .describe("each step is [label, status, detail?]"),
    }),
    component: function Steps({ props }) {
      const width = useWidth();
      return (
        <Box flexDirection="column">
          {props.steps.map(([label, status, detail], i) => {
            const s = STEP[status];
            const last = i === props.steps.length - 1;
            return (
              <Box key={i}>
                <Box width={2} flexShrink={0} flexDirection="column">
                  <Text color={color(s.fg)} bold>
                    {s.icon}
                  </Text>
                  {last ? null : (
                    <Box flexGrow={1} borderStyle={LINE} borderTop={false} borderBottom={false} borderRight={false} borderLeftColor={color("border")} />
                  )}
                </Box>
                <WithWidth width={Math.max(1, width - 2)}>
                  <Para text={label} style={status === "todo" ? { fg: "muted" } : { bold: status === "doing" }} />
                  {detail ? <Para text={detail} style={{ fg: "muted" }} /> : null}
                </WithWidth>
              </Box>
            );
          })}
        </Box>
      );
    },
  }),
  { group: "structured", example: `root = Steps([["Parse", "done"], ["Render", "doing", "golden tests at 40/80/160"], ["Ship", "todo"]])` },
);

export const Tree = pairtty(
  defineComponent({
    name: "Tree",
    description: "Tree drawn with ├── └── guides from an indented outline, e.g. a file layout.",
    props: z.object({ text: z.string().describe("one item per line; indentation sets nesting (strings may span lines)") }),
    component: function Tree({ props }) {
      return <Lines lines={drawTree(props.text, useWidth())} />;
    },
  }),
  { group: "structured", example: `root = Tree("src/\\n  cli.ts\\n  components/\\n    flow.tsx\\ntest/")` },
);

function CompareColumn({ option: [title, pros, cons] }: { option: [string, string[], string[]?] }) {
  const width = useWidth();
  const hang = [{ text: "  " }];
  return (
    <Box flexDirection="column">
      <Para text={title} style={{ bold: true, fg: "accent" }} />
      <Text color={color("border")}>{"─".repeat(Math.min(width, Math.max(4, strWidth(title.replace(/\*\*|`/g, "")))))}</Text>
      {pros.map((p, i) => (
        <Para key={`p${i}`} text={p} prefix={[{ text: "✓ ", fg: "green" }]} indent={hang} />
      ))}
      {(cons ?? []).map((c, i) => (
        <Para key={`c${i}`} text={c} prefix={[{ text: "✗ ", fg: "red" }]} indent={hang} />
      ))}
    </Box>
  );
}

export const Compare = pairtty(
  defineComponent({
    name: "Compare",
    description: "Options side by side with ✓ pros and ✗ cons. Stacks vertically in narrow panes.",
    props: z.object({
      options: z
        .array(z.tuple([z.string(), z.array(z.string()), z.array(z.string()).optional()]))
        .min(1)
        .describe("each option is [title, [pros...], [cons...]?]"),
    }),
    component: function Compare({ props }) {
      const width = useWidth();
      const opts = props.options as [string, string[], string[]?][];
      const gap = 3;
      const w = Math.floor((width - gap * (opts.length - 1)) / opts.length);
      if (w < 16)
        return (
          <Box flexDirection="column" gap={1}>
            {opts.map((o, i) => (
              <CompareColumn key={i} option={o} />
            ))}
          </Box>
        );
      return (
        <Box gap={gap}>
          {opts.map((o, i) => (
            <WithWidth key={i} width={w}>
              <CompareColumn option={o} />
            </WithWidth>
          ))}
        </Box>
      );
    },
  }),
  { group: "structured", example: `root = Compare([["Bun", ["fast start", "built-in test"], ["young ecosystem"]], ["Node", ["mature"], ["slower start"]]])` },
);
