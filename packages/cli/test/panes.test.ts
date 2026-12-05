import { beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { session } from "@pairtty/store/session/session.repository";
import type { ViewerOpen } from "../src/config/config.model.ts";
import { openViewer } from "../src/panes/panes.repository.ts";
import { self } from "../src/self.repository.ts";
import { sandbox } from "./sandbox.ts";

const box = sandbox("panes");
let dir = "";
let home = "";
function fresh() {
  dir = box.reset();
  home = join(dir, "it's home");
  process.env.PAIRTTY_HOME = home;
}
beforeEach(fresh);

type Open = Exclude<ViewerOpen, { open: "never" }>;
const view = [...self(), "view", "--session", "s"];

function fake(binVar: string, body = "") {
  const bin = join(dir, `fake-${binVar}`);
  const log = join(dir, `${binVar}.log`);
  writeFileSync(bin, `#!/bin/sh\nfor a in "$@"; do printf '%s\\037' "$a"; done >> '${log}'\necho >> '${log}'\n${body}\n`, { mode: 0o755 });
  process.env[binVar] = bin;
  return () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => l.split("\x1f").slice(0, -1))
      : [];
}

const open = (v: Open) => {
  const ch = session("s");
  mkdirSync(ch.dir, { recursive: true });
  return openViewer(ch, v);
};

const viaShell = (command: string) =>
  Bun.spawnSync(["sh", "-c", `for a in ${command}; do printf '%s\\n' "$a"; done`])
    .stdout.toString()
    .split("\n")
    .slice(0, -1);

test("tmux splits the agent's pane and runs the viewer through a shell command that keeps every argument whole", () => {
  const calls = fake("PAIRTTY_TMUX_BIN", "echo %9");
  process.env.TMUX_PANE = "%1";
  expect(open({ open: "tmux", direction: "down", ratio: 0.3, focus: true })).toEqual({ mux: "tmux", opened: "%9" });
  const [argv] = calls();
  expect(argv!.slice(0, -1)).toEqual(["split-window", "-t", "%1", "-v", "-p", "30", "-c", process.cwd(), "-P", "-F", "#{pane_id}"]);
  expect(viaShell(argv!.at(-1)!)).toEqual(["env", `PAIRTTY_HOME=${home}`, ...view]);
});

test("tmux keeps focus on the agent with -d and splits to the right by default", () => {
  const calls = fake("PAIRTTY_TMUX_BIN", "echo %9");
  process.env.TMUX_PANE = "%1";
  open({ open: "tmux", direction: "right", focus: false });
  const [argv] = calls();
  expect(argv!.slice(0, -1)).toEqual(["split-window", "-t", "%1", "-h", "-c", process.cwd(), "-P", "-F", "#{pane_id}", "-d"]);
});

test("herdr splits by pane id, then runs the viewer in the pane id it printed", () => {
  const calls = fake("HERDR_BIN_PATH", `[ "$2" = split ] && echo '{"result":{"pane":{"pane_id":"p2"}}}'; true`);
  process.env.HERDR_PANE_ID = "p1";
  expect(open({ open: "herdr", direction: "right", ratio: 0.4, focus: false })).toEqual({ mux: "herdr", opened: "p2" });
  const [split, run] = calls();
  expect(split).toEqual([
    "pane",
    "split",
    "p1",
    "--direction",
    "right",
    "--ratio",
    "0.4",
    "--no-focus",
    "--cwd",
    process.cwd(),
    "--env",
    `PAIRTTY_HOME=${home}`,
  ]);
  expect(run!.slice(0, 3)).toEqual(["pane", "run", "p2"]);
  expect(viaShell(run![3]!)).toEqual(view);
});

test("herdr asked to focus passes --focus and no ratio", () => {
  const calls = fake("HERDR_BIN_PATH", `echo '{"result":{"pane":{"pane_id":"p2"}}}'`);
  process.env.HERDR_PANE_ID = "p1";
  open({ open: "herdr", direction: "down", focus: true });
  expect(calls()[0]).toEqual(["pane", "split", "p1", "--direction", "down", "--focus", "--cwd", process.cwd(), "--env", `PAIRTTY_HOME=${home}`]);
});

test("herdr fails the launch when its split prints no pane id, or its run fails", () => {
  fake("HERDR_BIN_PATH", "echo not json");
  process.env.HERDR_PANE_ID = "p1";
  expect(open({ open: "herdr", direction: "right", focus: false })).toEqual({ mux: "herdr", failed: "herdr pane split printed no pane id: not json" });

  fresh();
  process.env.HERDR_PANE_ID = "p1";
  fake(
    "HERDR_BIN_PATH",
    `if [ "$2" = split ]; then echo '{"result":{"pane":{"pane_id":"p2"}}}'; else echo '{"error":{"message":"pane p2 is gone"}}'; exit 1; fi`,
  );
  expect(open({ open: "herdr", direction: "right", focus: false })).toEqual({ mux: "herdr", failed: "herdr pane run exited 1: pane p2 is gone" });
});

test("zellij opens a new pane next to its focused one and gives focus back unless asked to keep it", () => {
  const calls = fake("PAIRTTY_ZELLIJ_BIN", `[ "$2" = new-pane ] && echo terminal_4; true`);
  process.env.ZELLIJ_PANE_ID = "2";
  expect(open({ open: "zellij", direction: "down", focus: false })).toEqual({ mux: "zellij", opened: "terminal_4" });
  expect(calls()).toEqual([
    ["action", "new-pane", "--direction", "down", "--cwd", process.cwd(), "--", "env", `PAIRTTY_HOME=${home}`, ...view],
    ["action", "focus-previous-pane"],
  ]);

  fresh();
  process.env.ZELLIJ_PANE_ID = "2";
  const focused = fake("PAIRTTY_ZELLIJ_BIN");
  expect(open({ open: "zellij", direction: "right", focus: true })).toEqual({ mux: "zellij", opened: null });
  expect(focused().map((c) => c[1])).toEqual(["new-pane"]);
});

test("wezterm splits by pane id with a percent and reactivates the agent's pane unless asked to focus", () => {
  const calls = fake("PAIRTTY_WEZTERM_BIN", `[ "$2" = split-pane ] && echo 8; true`);
  process.env.WEZTERM_PANE = "3";
  expect(open({ open: "wezterm", direction: "down", ratio: 0.25, focus: false })).toEqual({ mux: "wezterm", opened: "8" });
  expect(calls()).toEqual([
    ["cli", "split-pane", "--pane-id", "3", "--bottom", "--percent", "25", "--cwd", process.cwd(), "--", "env", `PAIRTTY_HOME=${home}`, ...view],
    ["cli", "activate-pane", "--pane-id", "3"],
  ]);

  fresh();
  process.env.WEZTERM_PANE = "3";
  const focused = fake("PAIRTTY_WEZTERM_BIN", "echo 8");
  open({ open: "wezterm", direction: "right", focus: true });
  expect(focused().map((c) => c.slice(0, 5))).toEqual([["cli", "split-pane", "--pane-id", "3", "--right"]]);
});

test("kitty launches a window next to the agent's with kitten @ launch", () => {
  const calls = fake("PAIRTTY_KITTEN_BIN", "echo 12");
  process.env.KITTY_WINDOW_ID = "5";
  expect(open({ open: "kitty", direction: "right", ratio: 0.5, focus: false })).toEqual({ mux: "kitty", opened: "12" });
  expect(calls()).toEqual([
    [
      "@",
      "launch",
      "--type=window",
      "--location=vsplit",
      "--cwd",
      process.cwd(),
      "--bias",
      "50",
      "--keep-focus",
      "--match",
      "window_id:5",
      "--next-to",
      "id:5",
      "--",
      "env",
      `PAIRTTY_HOME=${home}`,
      ...view,
    ],
  ]);

  fresh();
  process.env.KITTY_WINDOW_ID = "5";
  const focused = fake("PAIRTTY_KITTEN_BIN");
  expect(open({ open: "kitty", direction: "down", focus: true })).toEqual({ mux: "kitty", opened: null });
  expect(focused()[0]!.slice(0, 6)).toEqual(["@", "launch", "--type=window", "--location=hsplit", "--cwd", process.cwd()]);
  expect(focused()[0]).not.toContain("--keep-focus");
});

test("open = pane picks the innermost multiplexer the agent runs in", () => {
  const tmux = fake("PAIRTTY_TMUX_BIN", "echo %9");
  const wezterm = fake("PAIRTTY_WEZTERM_BIN", "echo 8");
  process.env.WEZTERM_PANE = "3";
  process.env.TMUX_PANE = "%1";
  expect(open({ open: "pane", direction: "right", focus: true })).toEqual({ mux: "tmux", opened: "%9" });
  expect([tmux().length, wezterm().length]).toEqual([1, 0]);
});

test("no launch is tried outside a multiplexer, or outside the one the config names", () => {
  const tmux = fake("PAIRTTY_TMUX_BIN", "echo %9");
  expect(open({ open: "pane", direction: "right", focus: false })).toBeNull();
  process.env.WEZTERM_PANE = "3";
  expect(open({ open: "tmux", direction: "right", focus: false })).toBeNull();
  expect(tmux()).toEqual([]);
});

test.each([
  ["stderr", "echo 'no server running' >&2; exit 3", "tmux split-window exited 3: no server running"],
  ["stdout when stderr is empty", "echo 'only stdout'; exit 4", "tmux split-window exited 4: only stdout"],
  ["no output", "exit 1", "tmux split-window exited 1"],
  ["a signal", "kill -9 $$", "tmux split-window exited on a signal"],
])("a multiplexer that fails reports its %s", (_name, body, why) => {
  fake("PAIRTTY_TMUX_BIN", body);
  process.env.TMUX_PANE = "%1";
  expect(open({ open: "tmux", direction: "right", focus: false })).toEqual({ mux: "tmux", failed: why });
});

test("a multiplexer binary that cannot start is named in the failure", () => {
  process.env.PAIRTTY_TMUX_BIN = join(dir, "missing-tmux");
  process.env.TMUX_PANE = "%1";
  expect(open({ open: "tmux", direction: "right", focus: false })).toMatchObject({
    mux: "tmux",
    failed: expect.stringContaining(`cannot run ${join(dir, "missing-tmux")}: `),
  });
});
