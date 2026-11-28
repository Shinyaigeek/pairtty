import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useWidth } from "../context.view.tsx";
import { Lines } from "../ink/lines.view.tsx";
import { pairtty } from "../library.model.ts";
import { drawBarChart, drawLineChart, drawSparkline } from "../text/charts.model.ts";

export const BarChart = pairtty(
  defineComponent({
    name: "BarChart",
    description: "Horizontal bar chart with labels and values.",
    props: z.object({
      data: z
        .array(z.tuple([z.string(), z.number()]))
        .min(1)
        .describe("bars as [label, value]"),
      title: z.string().optional().describe("chart title"),
      unit: z.string().optional().describe('suffix after each value, e.g. "ms"'),
    }),
    component: function BarChart({ props }) {
      return <Lines lines={drawBarChart(props, useWidth())} />;
    },
  }),
  { group: "charts", example: `root = BarChart([["Mon", 3200], ["Tue", 4100], ["Wed", 3800], ["Ｔｈｕ", 4600]], "Sessions")` },
);

export const Sparkline = pairtty(
  defineComponent({
    name: "Sparkline",
    description: "One-line trend with last value and min–max. Long series are resampled to fit.",
    props: z.object({
      values: z.array(z.number()).min(1).describe("numbers in time order"),
      label: z.string().optional().describe("label before the line"),
    }),
    component: function Sparkline({ props }) {
      return <Lines lines={drawSparkline(props, useWidth())} />;
    },
  }),
  { group: "charts", example: `root = Sparkline([3, 5, 4, 8, 12, 9, 14, 13, 18], "deploys/day")` },
);

export const LineChart = pairtty(
  defineComponent({
    name: "LineChart",
    description: "Braille line chart (2x4 dots per cell) with a y-axis and legend. Several series get distinct colours.",
    props: z.object({
      series: z
        .array(z.tuple([z.string(), z.array(z.number()).min(2)]))
        .min(1)
        .describe("lines as [name, [values...]]"),
      title: z.string().optional().describe("chart title"),
      height: z.number().optional().describe("plot height in rows (default 8)"),
      labels: z.array(z.string()).optional().describe("x-axis labels: the first and last are shown under the axis"),
    }),
    component: function LineChart({ props }) {
      return <Lines lines={drawLineChart(props, useWidth())} />;
    },
  }),
  {
    group: "charts",
    example: `root = LineChart([["p95", [120, 135, 128, 160, 210, 180, 150]], ["p50", [40, 42, 41, 45, 60, 52, 48]]], "Latency (ms)", null, ["Mon", "Sun"])`,
  },
);
