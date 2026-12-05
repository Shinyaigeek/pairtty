import { expect, test } from "bun:test";
import type { Session } from "@pairtty/store/session/session.model";
import type { Replaced, Viewer } from "../src/show/show.model.ts";
import { showLine, whereText } from "../src/show/show.view.ts";

const ch = { name: "agent-1" } as Session;
const ID = "20261128-abc";

const cases: [string, Viewer, Replaced][] = [
  ["here", "here", null],
  ["here, newest replaced", "here", "newest"],
  ["here, older replaced", "here", "older"],
  ["none", "none", null],
  ["starting", { mux: "tmux", starting: true }, null],
  ["opened with id", { mux: "wezterm", opened: "7" }, null],
  ["opened without id", { mux: "zellij", opened: null }, null],
  ["failed", { mux: "kitty", failed: "kitten exited 1" }, null],
  ["one other", { other: ["b"] }, null],
  ["two others", { other: ["b", "c"] }, null],
];

test.each(cases)("showLine puts the doc id second for %s", (_name, v, replaced) => {
  expect(showLine(ch, ID, v, replaced).split(" ")[1]).toBe(ID);
});

test.each(cases)(
  "whereText warns off a pane claim when nothing was opened, and points at pairtty view when nothing shows the doc, for %s",
  (_name, v, replaced) => {
    const opened = typeof v === "object" && ("opened" in v || "starting" in v);
    const shown = v === "here" || opened;
    expect(whereText(ch, v, replaced).includes("Do not say a pane was opened")).toBe(v === "none" || (typeof v === "object" && "failed" in v));
    expect(whereText(ch, v, replaced).includes("`pairtty view")).toBe(!shown);
  },
);

test("a replace says whether the doc is the viewer's newest", () => {
  expect(showLine(ch, ID, "here", "newest")).toStartWith(`replaced ${ID} in the open viewer (`);
  expect(showLine(ch, ID, "here", "older")).toStartWith(`replaced ${ID} in the open viewer as an older doc`);
  expect(showLine(ch, ID, "here", null)).toBe(`shown ${ID} in the open viewer`);
  expect(whereText(ch, "here", "older")).toContain("This doc is not its newest");
  expect(whereText(ch, "here", "newest")).toContain("redraws this doc in place now");
  expect(whereText(ch, "here", null)).toBe("It is showing in the user's open pairtty viewer.");
});

test("a launched pane is named by multiplexer and, when printed, by pane id", () => {
  expect(showLine(ch, ID, { mux: "wezterm", opened: "7" }, null)).toBe(`stored ${ID} and opened a viewer in a new wezterm pane 7`);
  expect(showLine(ch, ID, { mux: "zellij", opened: null }, null)).toBe(`stored ${ID} and opened a viewer in a new zellij pane`);
  expect(whereText(ch, { mux: "wezterm", opened: "7" }, null)).toContain("a new wezterm pane (7);");
  expect(whereText(ch, { mux: "zellij", opened: null }, null)).toContain("a new zellij pane;");
  expect(showLine(ch, ID, { mux: "tmux", starting: true }, null)).toContain("opened in tmux a moment ago is starting");
  expect(whereText(ch, { mux: "tmux", starting: true }, null)).toContain("in tmux a moment ago is still starting");
});

test("a failed launch carries the reason", () => {
  const v: Viewer = { mux: "kitty", failed: "kitten exited 1" };
  expect(showLine(ch, ID, v, null)).toContain("could not open one in kitty: kitten exited 1");
  expect(whereText(ch, v, null)).toContain("could not open one in kitty (kitten exited 1)");
});

test("a viewer on other sessions names them and how to switch to this one", () => {
  expect(showLine(ch, ID, { other: ["b"] }, null)).toBe(`stored ${ID} in session agent-1; the open viewer is on b (press s there to switch)`);
  expect(showLine(ch, ID, { other: ["b", "c"] }, null)).toBe(
    `stored ${ID} in session agent-1; the open viewers are on other sessions: b, c (press s in one to switch)`,
  );
  expect(whereText(ch, { other: ["b"] }, null)).toStartWith("The open viewer is on another session (b); this one is agent-1.");
  expect(whereText(ch, { other: ["b", "c"] }, null)).toStartWith("The open viewers are on other sessions (b, c); this one is agent-1.");
  expect(whereText(ch, { other: ["b"] }, null)).toContain("`pairtty view --session agent-1`");
});
