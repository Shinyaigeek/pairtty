import { defineComponent } from "@openuidev/react-lang";
import { Box } from "ink";
import type { ReactElement } from "react";
import { z } from "zod";
import { useWidth } from "../context.view.tsx";
import { Para } from "../ink/inline.view.tsx";
import { Lines } from "../ink/lines.view.tsx";
import { pairtty } from "../library.model.ts";
import { drawCode } from "../text/code.model.ts";
import { parseMarkdown, type Block } from "../text/markdown.model.ts";
import { drawTable } from "../text/structured.model.ts";
import { Bar, HeadingView, Rule } from "./layout.view.tsx";
import { ListView } from "./structured.view.tsx";

function MarkdownBlock({ block }: { block: Block }): ReactElement {
  const width = useWidth();
  switch (block.kind) {
    case "heading":
      return <HeadingView text={block.text} level={block.level} />;
    case "paragraph":
      return <Para text={block.text} />;
    case "list":
      return <ListView items={block.items} />;
    case "code":
      return <Lines lines={drawCode(block, width)} />;
    case "quote":
      return (
        <Bar fg="border">
          <Para text={block.text} style={{ fg: "muted" }} />
        </Bar>
      );
    case "rule":
      return <Rule />;
    case "table":
      return <Lines lines={drawTable(block, width)} />;
  }
}

export const Markdown = pairtty(
  defineComponent({
    name: "Markdown",
    description:
      "Markdown prose: headings, paragraphs, bullet and numbered lists, fenced code, blockquotes, rules and pipe tables, drawn like the matching components.",
    props: z.object({ text: z.string().describe("Markdown source; a string literal may span lines") }),
    component: ({ props }) => (
      <Box flexDirection="column" gap={1}>
        {parseMarkdown(props.text).map((block, i) => (
          <MarkdownBlock key={i} block={block} />
        ))}
      </Box>
    ),
  }),
  {
    group: "layout",
    example: `root = Markdown("# Rollout\\n\\nStep **one** is done, see [the plan](docs/plan.md).\\n\\n- api\\n- worker\\n  - ｗｉｄｅ ｉｔｅｍ")`,
  },
);
