import { defineComponent } from "@openuidev/react-lang";
import { Box, Text } from "ink";
import { z } from "zod";
import { useWidth } from "../context.view.tsx";
import { color } from "../palette.model.ts";
import stringWidth from "../ink/string-width.ts";
import { pairtty } from "../library.model.ts";
import { truncate } from "../text/width.model.ts";

export const Progress = pairtty(
  defineComponent({
    name: "Progress",
    description: "Labelled progress bars, one per row, e.g. migration or rollout progress.",
    props: z.object({
      items: z
        .array(z.tuple([z.string(), z.number(), z.number().optional()]))
        .min(1)
        .describe("rows as [label, done, total?]; total defaults to 100"),
    }),
    component: function Progress({ props }) {
      const width = useWidth();
      const labelW = Math.min(Math.max(...props.items.map(([l]) => stringWidth(l))), Math.floor(width / 3));
      const barW = Math.max(1, width - labelW - 7);
      return (
        <Box flexDirection="column">
          {props.items.map(([label, done, total = 100], i) => {
            const frac = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
            const filled = Math.round(frac * barW);
            return (
              <Box key={i} gap={1}>
                <Box width={labelW} flexShrink={0}>
                  <Text color={color("muted")}>{truncate(label, labelW)}</Text>
                </Box>
                <Text>
                  <Text color={color(frac === 1 ? "green" : "accent")}>{"█".repeat(filled)}</Text>
                  <Text color={color("border")}>{"░".repeat(barW - filled)}</Text>
                </Text>
                <Text bold>{`${Math.round(frac * 100)}%`.padStart(4)}</Text>
              </Box>
            );
          })}
        </Box>
      );
    },
  }),
  { group: "charts", example: `root = Progress([["tables migrated", 2, 5], ["rollout", 40], ["ｔｅｓｔｓ", 212, 212]])` },
);
