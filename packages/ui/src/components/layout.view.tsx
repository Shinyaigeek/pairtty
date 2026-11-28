import { defineComponent } from "@openuidev/react-lang";
import { Box, Text as InkText } from "ink";
import type { ReactNode } from "react";
import { z } from "zod";
import { useWidth, WithWidth } from "../context.view.tsx";
import { Para } from "../ink/inline.view.tsx";
import { color } from "../palette.model.ts";
import { pairtty } from "../library.model.ts";
import { strWidth, truncate } from "../text/width.model.ts";

const children = z.array(z.any());

export const Stack = pairtty(
  defineComponent({
    name: "Stack",
    description: "Vertical stack of blocks. The usual `root`.",
    props: z.object({
      children: children.describe("blocks drawn top to bottom"),
      gap: z.number().optional().describe("blank lines between children (default 1)"),
    }),
    component: ({ props, renderNode }) => (
      <Box flexDirection="column" gap={Math.max(0, props.gap ?? 1)}>
        {renderNode(props.children)}
      </Box>
    ),
  }),
  { group: "layout", focusable: false, example: `root = Stack([head, body])\nhead = Heading("Hello")\nbody = Text("Stacks draw children top to bottom.")` },
);

export const Row = pairtty(
  defineComponent({
    name: "Row",
    description: "Side-by-side columns of equal width. Falls back to a vertical stack when the pane is too narrow.",
    props: z.object({
      children: children.describe("blocks drawn side by side"),
      gap: z.number().optional().describe("cells between columns (default 2)"),
      min: z.number().optional().describe("minimum column width; narrower panes stack the children instead (default 24)"),
    }),
    component: function Row({ props, renderNode }) {
      const width = useWidth();
      const kids = props.children;
      const n = kids.length;
      const gap = Math.max(0, props.gap ?? 2);
      const col = Math.floor((width - gap * (n - 1)) / Math.max(1, n));
      if (n <= 1 || col < (props.min ?? 24))
        return (
          <Box flexDirection="column" gap={1}>
            {renderNode(kids)}
          </Box>
        );
      return (
        <Box flexDirection="row" gap={gap}>
          {kids.map((c, i) => (
            <WithWidth key={i} width={i === n - 1 ? width - (col + gap) * (n - 1) : col}>
              {renderNode(c)}
            </WithWidth>
          ))}
        </Box>
      );
    },
  }),
  { group: "layout", focusable: false, example: `root = Row([a, b])\na = Card([Text("left")], "A")\nb = Card([Text("right")], "B")` },
);

export const Card = pairtty(
  defineComponent({
    name: "Card",
    description: "Rounded box around its children, with an optional title in the top border.",
    props: z.object({
      children: children.describe("blocks inside the card"),
      title: z.string().optional().describe("title drawn in the top border"),
    }),
    component: function Card({ props, renderNode }) {
      const width = useWidth();
      const inner = width - 4;
      const body = (
        <Box flexDirection="column" gap={1}>
          {renderNode(props.children)}
        </Box>
      );
      if (inner < 4) return body;
      const title = props.title ? truncate(` ${props.title} `, width - 4) : "";
      return (
        <Box flexDirection="column" width={width}>
          <InkText>
            <InkText color={color("border")}>╭─</InkText>
            <InkText bold>{title}</InkText>
            <InkText color={color("border")}>{"─".repeat(width - 3 - strWidth(title))}╮</InkText>
          </InkText>
          <Box borderStyle="round" borderTop={false} borderColor={color("border")} paddingX={1}>
            <WithWidth width={inner}>{body}</WithWidth>
          </Box>
        </Box>
      );
    },
  }),
  { group: "layout", example: `root = Card([Text("Build is **green** on main.")], "Status")` },
);

export function HeadingView({ text, level = 1 }: { text: string; level?: number }) {
  const width = useWidth();
  const style = level <= 2 ? { bold: true, fg: "accent" } : { bold: true };
  const prefix = level <= 1 ? "" : level === 2 ? "▍ " : "· ";
  return (
    <Box flexDirection="column">
      <Para text={text} style={style} prefix={prefix ? [{ text: prefix, fg: "accent" }] : []} />
      {level <= 1 ? (
        <InkText color={color("accent")} dimColor>
          {"━".repeat(width)}
        </InkText>
      ) : null}
    </Box>
  );
}

export const Heading = pairtty(
  defineComponent({
    name: "Heading",
    description: "Section heading. Level 1 gets a rule underneath.",
    props: z.object({
      text: z.string().describe("heading text (inline markup allowed)"),
      level: z.number().optional().describe("1 (largest) to 3 (default 1)"),
    }),
    component: ({ props }) => <HeadingView text={props.text} level={props.level} />,
  }),
  { group: "layout", example: `root = Heading("Release plan", 1)` },
);

export const Text = pairtty(
  defineComponent({
    name: "Text",
    description: "Wrapped paragraph with inline markup. Wide text (CJK, fullwidth letters, emoji) wraps by cell width.",
    props: z.object({
      text: z.string().describe("paragraph text; supports **bold**, `code`, _em_ and \\n line breaks"),
      tone: z.enum(["normal", "muted"]).optional().describe('"muted" dims the text (default "normal")'),
    }),
    component: ({ props }) => <Para text={props.text} style={props.tone === "muted" ? { fg: "muted" } : {}} />,
  }),
  { group: "layout", example: `root = Text("pairtty draws **text cells**, not pixels. ＷＩＤＥ ｔｅｘｔ ｗｒａｐｓ ｔｏｏ．")` },
);

export function Rule({ label }: { label?: string }) {
  const width = useWidth();
  const text = label ? truncate(` ${label} `, Math.max(0, width - 4)) : "";
  const left = Math.floor((width - strWidth(text)) / 2);
  if (!text) return <InkText color={color("border")}>{"─".repeat(width)}</InkText>;
  return (
    <InkText>
      <InkText color={color("border")}>{"─".repeat(left)}</InkText>
      <InkText color={color("muted")}>{text}</InkText>
      <InkText color={color("border")}>{"─".repeat(width - left - strWidth(text))}</InkText>
    </InkText>
  );
}

export const Separator = pairtty(
  defineComponent({
    name: "Separator",
    description: "Horizontal rule, optionally labelled.",
    props: z.object({ label: z.string().optional().describe("text centered in the rule") }),
    component: ({ props }) => <Rule label={props.label} />,
  }),
  { group: "layout", example: `root = Separator("details")` },
);

const CALLOUT = {
  info: { icon: "ℹ", fg: "blue" },
  warn: { icon: "!", fg: "yellow" },
  error: { icon: "✗", fg: "red" },
  success: { icon: "✓", fg: "green" },
} as const;

const BAR = { topLeft: "", top: "", topRight: "", right: "", bottomRight: "", bottom: "", bottomLeft: "", left: "▌" };

export function Bar({ fg, children }: { fg: string; children: ReactNode }) {
  const width = useWidth();
  return (
    <Box borderStyle={BAR} borderTop={false} borderBottom={false} borderRight={false} borderLeftColor={color(fg)} paddingLeft={1}>
      <WithWidth width={Math.max(1, width - 2)}>{children}</WithWidth>
    </Box>
  );
}

export const Callout = pairtty(
  defineComponent({
    name: "Callout",
    description: "Highlighted note with a coloured bar: info, warn, error or success.",
    props: z.object({
      text: z.string().describe("message (inline markup allowed)"),
      kind: z.enum(["info", "warn", "error", "success"]).optional().describe('colour and icon (default "info")'),
      title: z.string().optional().describe("bold first line"),
    }),
    component: function Callout({ props }) {
      const k = CALLOUT[props.kind ?? "info"];
      const icon = { text: `${k.icon} `, fg: k.fg, bold: true };
      return (
        <Bar fg={k.fg}>
          {props.title ? <Para text={props.title} style={{ bold: true, fg: k.fg }} prefix={[icon]} /> : null}
          <Para text={props.text} prefix={props.title ? [] : [icon]} indent={props.title ? [] : [{ text: "  " }]} />
        </Bar>
      );
    },
  }),
  { group: "layout", example: `root = Callout("Migrations run **before** deploy.", "warn", "Heads up")` },
);
