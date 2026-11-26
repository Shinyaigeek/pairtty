import { afterAll, expect, mock, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// openViewer's calls are synchronous, so a second `pairtty show` cannot run between two syscalls of the first.
// It runs inside a hook on the first one's next write in the session instead. The real functions are taken before the mock.
const real = { ...fs };
let hook: { match: (path: string) => boolean; run: () => void } | null = null;
mock.module("node:fs", () => ({
  ...real,
  writeFileSync(path: fs.PathOrFileDescriptor, ...rest: never[]) {
    const h = hook;
    if (h && typeof path === "string" && h.match(path)) {
      hook = null;
      h.run();
    }
    return (real.writeFileSync as (...a: unknown[]) => void)(path, ...rest);
  },
}));
const { openViewer } = await import("../src/panes.ts");
const { session } = await import("@pairtty/store/store");

const envBefore = { PAIRTTY_HOME: process.env.PAIRTTY_HOME, PAIRTTY_TMUX_BIN: process.env.PAIRTTY_TMUX_BIN, TMUX_PANE: process.env.TMUX_PANE };
afterAll(() => {
  for (const [k, v] of Object.entries(envBefore)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

/** A session, and a fake tmux that logs each split it is asked for. */
function setup() {
  const dir = real.mkdtempSync(join(tmpdir(), "pairtty-launch-"));
  process.env.PAIRTTY_HOME = join(dir, "home");
  const ch = session("s");
  real.mkdirSync(ch.dir, { recursive: true });
  const log = join(dir, "splits");
  const tmux = join(dir, "tmux");
  real.writeFileSync(tmux, `#!/bin/sh\necho split >> '${log}'\necho %9\n`, { mode: 0o755 });
  process.env.PAIRTTY_TMUX_BIN = tmux;
  process.env.TMUX_PANE = "%1";
  const splits = () => (real.existsSync(log) ? real.readFileSync(log, "utf8").split("\n").filter(Boolean).length : 0);
  return { ch, tmux, splits };
}

const tmuxRight = { open: "tmux", direction: "right", focus: false } as const;

test("AtMostOneLaunch holds: two shows at once for a session no viewer shows open one pane", () => {
  const { ch, splits } = setup();
  let second: unknown = null;
  // The first show has found no recent launch and is about to record its own. The second show runs now.
  hook = { match: (p) => p.startsWith(ch.dir), run: () => (second = openViewer(ch, tmuxRight)) };
  const first = openViewer(ch, tmuxRight);
  expect(splits()).toBe(1);
  expect([first, second]).toContainEqual({ mux: "tmux", starting: true });
});

test("a show within the grace of a launch reports the viewer as starting, and one after a failed launch opens a pane", () => {
  const { ch, splits } = setup();
  expect(openViewer(ch, tmuxRight)).toEqual({ mux: "tmux", opened: "%9" });
  expect(openViewer(ch, tmuxRight)).toEqual({ mux: "tmux", starting: true });
  expect(splits()).toBe(1);

  const other = setup();
  process.env.PAIRTTY_TMUX_BIN = "/nonexistent/tmux";
  expect(openViewer(other.ch, tmuxRight)).toMatchObject({ mux: "tmux", failed: expect.any(String) });
  process.env.PAIRTTY_TMUX_BIN = other.tmux;
  expect(openViewer(other.ch, tmuxRight)).toEqual({ mux: "tmux", opened: "%9" });
  expect(other.splits()).toBe(1);
});
