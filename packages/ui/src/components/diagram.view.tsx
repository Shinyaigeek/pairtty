import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useWidth } from "../context.view.tsx";
import { Lines } from "../ink/lines.view.tsx";
import { pairtty } from "../library.model.ts";
import { checkFlow, drawFlow, type FlowProps } from "../text/flow.model.ts";

export const Flow = pairtty(
  defineComponent({
    name: "Flow",
    description:
      "Layered box-and-arrow diagram (architecture, pipelines, state flows). Labels sit on the arrows; labels that do not fit are listed under the diagram. Too wide for the pane, it switches direction, then becomes an arrow list.",
    props: z.object({
      edges: z.array(z.tuple([z.string(), z.string(), z.string().optional()])).describe("arrows as [from, to, label?]; ids refer to nodes"),
      nodes: z
        .array(z.union([z.string(), z.tuple([z.string(), z.string()])]))
        .optional()
        .describe("node ids, or [id, label] for a longer label; optional when edges name every node"),
      direction: z.enum(["TD", "LR"]).optional().describe('"TD" top-down or "LR" left-to-right (default "TD")'),
      title: z.string().optional().describe("caption above the diagram"),
    }),
    component: function Flow({ props }) {
      return <Lines lines={drawFlow(props as FlowProps, useWidth())} />;
    },
  }),
  {
    group: "diagram",
    check: (props) => checkFlow(props as FlowProps),
    example: `root = Flow([["web", "api", "HTTPS"], ["api", "db", "SQL"], ["api", "queue"], ["queue", "worker"], ["worker", "db"]], [["web", "Web app"], "api", ["db", "Postgres"], "queue", "worker"], "TD")`,
  },
);
