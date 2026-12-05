import { describe, expect, test } from "bun:test";
import { drawBarChart, drawLineChart } from "../src/text/charts.model.ts";
import { drawCode, highlight } from "../src/text/code.model.ts";
import { drawFlow, type FlowProps } from "../src/text/flow.model.ts";
import { scan } from "../src/text/scan.model.ts";
import { clipLine, padLine, plain, span } from "../src/text/span.model.ts";
import { kvLines } from "../src/text/structured.model.ts";
import { strWidth } from "../src/text/width.model.ts";

const text = (lines: { text: string }[][]) => lines.map(plain);
const flow = (props: FlowProps, width: number) => text(drawFlow(props, width));

describe("spans", () => {
  test("padLine fills a line to the width with spaces and leaves a full line alone", () => {
    expect(padLine([span("ab", { bold: true })], 4)).toEqual([span("ab", { bold: true }), span("  ")]);
    expect(padLine([span("abcd")], 2)).toEqual([span("abcd")]);
  });

  test("clipLine cuts inside a span and keeps that span's style", () => {
    expect(clipLine([span("ab"), span("cd", { fg: "accent" })], 3)).toEqual([span("ab"), span("c", { fg: "accent" })]);
  });

  test("clipLine fills the cell a cut wide character would straddle with a space", () => {
    const out = clipLine([span("ab", { bold: true }), span("ＷＩ")], 3);
    expect(out).toEqual([span("ab", { bold: true }), span(" ")]);
    expect(strWidth(plain(out))).toBe(3);
  });
});

describe("narrow charts, code and key-values", () => {
  test("a bar chart with no room for bars prints the truncated label and the value", () => {
    expect(
      text(
        drawBarChart(
          {
            data: [
              ["apples", 12],
              ["pears", 3],
            ],
            unit: " kg",
          },
          8,
        ),
      ),
    ).toEqual(["a… 12 kg", "p… 3 kg"]);
  });

  test("a line chart with no room to plot lists each series' values", () => {
    expect(text(drawLineChart({ series: [["load", [1, 22, 3]]] }, 6))).toEqual(["load:", "1, 22,", "3"]);
  });

  test("numbers, with a fraction, an exponent or a unit suffix, are one magenta token", () => {
    const nums = highlight("x = 42 + 1.5e3ms", "ts").filter((s) => s.fg === "magenta");
    expect(nums.map((s) => s.text)).toEqual(["42", "1.5e3ms"]);
  });

  test("code too narrow for a gutter drops the line numbers and hard-wraps", () => {
    expect(text(drawCode({ lang: "ts", text: "const n = 1;\nreturn n;" }, 10))).toEqual(["ts", "const n = ", "1;", "return n;"]);
  });

  test("key-values too narrow for a value column put each value under its key", () => {
    expect(text(kvLines([["owner", "platform team"]], 10))).toEqual(["owner", "  platform", "  team"]);
  });
});

describe("flow layout", () => {
  test("a self-loop is drawn as a legend line under the boxes", () => {
    const out = flow({ edges: [["a", "a", "retry"]] }, 40);
    expect(out.slice(-4)).toEqual(["╭───╮", "│ a │", "╰───╯", "· a ↺ retry"]);
  });

  test("a label on a straight edge sits beside the edge", () => {
    expect(flow({ edges: [["c", "b", "x"]] }, 80)).toEqual(["╭───╮", "│ c │", "╰─┬─╯", "  │", "  │ x", "  ▼", "╭───╮", "│ b │", "╰───╯"]);
  });

  test("a label too long for its edge's short bend goes beside the edge's straight part", () => {
    expect(
      flow(
        {
          edges: [
            ["c", "b", "x"],
            ["a", "b"],
          ],
        },
        80,
      ),
    ).toEqual(["╭───╮  ╭───╮", "│ c │  │ a │", "╰─┬─╯  ╰─┬─╯", "  │      │", "  ╰──╮ ╭─╯", "   x │ │", "     ▼ ▼", "   ╭─────╮", "   │  b  │", "   ╰─────╯"]);
  });

  test("edges into one node arrive at their own rows when their ports would collide", () => {
    const out = flow(
      {
        edges: [
          ["b", "c"],
          ["b", "c", "x"],
          ["d", "c"],
        ],
        direction: "LR",
      },
      80,
    );
    expect(out.filter((l) => l.includes("▶│"))).toHaveLength(3);
    expect(out.join("\n")).toContain("─x─");
  });

  test("every edge into a crowded node keeps its own row, labels included", () => {
    const out = flow(
      {
        edges: [
          ["b", "c"],
          ["a", "c"],
          ["a", "c", "x"],
          ["a", "c", "x"],
        ],
        direction: "LR",
      },
      80,
    );
    expect(out.filter((l) => l.includes("▶│"))).toHaveLength(4);
    expect(out.filter((l) => /─x─+▶/.test(l))).toHaveLength(2);
  });

  test("a label whose bend is too crowded is drawn beside a straight part, not in the legend", () => {
    const out = flow(
      {
        edges: [
          ["c", "a"],
          ["c", "a", "x"],
          ["c", "d"],
          ["b", "a"],
        ],
      },
      80,
    );
    expect(out.some((l) => / x /.test(l))).toBe(true);
    expect(out.some((l) => l.startsWith("·"))).toBe(false);
  });

  test("a flow no box layout fits lists its edges, then the nodes no edge touches", () => {
    const out = flow(
      {
        edges: [
          ["alpha", "beta", "x"],
          ["beta", "gamma"],
        ],
        nodes: ["alpha", "beta", "gamma", "lone"],
      },
      8,
    );
    expect(out.join("\n")).not.toContain("╭");
    expect(out[0]).toBe("alpha");
    expect(out[1]).toBe("    ─x→");
    expect(out.at(-1)).toBe("lone");
    for (const l of out) expect(strWidth(l)).toBeLessThanOrEqual(8);
  });
});

describe("markdown scan", () => {
  test("a [ with no closing ] stays text, and markup after it still applies", () => {
    expect(scan("see [docs **here**", "markdown")).toEqual([
      { kind: "text", text: "see [docs ", raw: false },
      { kind: "mark", style: "bold", open: true, text: "**", matched: true },
      { kind: "text", text: "here", raw: false },
      { kind: "mark", style: "bold", open: false, text: "**", matched: true },
    ]);
  });
});
