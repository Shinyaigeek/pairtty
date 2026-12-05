import { expect, test } from "bun:test";
import { drawFlow, type FlowProps } from "../src/text/flow.model.ts";
import { plain } from "../src/text/span.model.ts";

const flow = (edges: FlowProps["edges"]) => drawFlow({ edges }, 80).map(plain);
const diagram = (rows: string[]) => rows.filter((l) => !l.startsWith("·"));

test.failing("a self-loop leaves the diagram as it is without the loop", () => {
  expect(
    diagram(
      flow([
        ["a", "b"],
        ["b", "b"],
      ]),
    ),
  ).toEqual(flow([["a", "b"]]));
});

test.failing("a self-loop on a node that two paths pass through draws", () => {
  const diamond: FlowProps["edges"] = [
    ["a", "b"],
    ["a", "c"],
    ["b", "d"],
    ["c", "d"],
  ];
  const looped = flow([...diamond, ["b", "b", "retry"]]);
  expect(diagram(looped)).toEqual(flow(diamond));
  expect(looped).toContain("· b ↺ retry");
});
