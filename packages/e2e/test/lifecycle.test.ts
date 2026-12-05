import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { example, useSandbox } from "../src/harness.ts";

const box = useSandbox();

test("show without a viewer stores the doc, says so, and starts nothing", () => {
  const t = box.current;
  const r = t.show({ file: example("interactive") });
  expect(r.out).toContain("no viewer is open");
  expect(t.viewers()).toEqual([]);
  expect(t.tmux("list-sessions").code).not.toBe(0);
});

test("the viewer opens on the newest stored doc and follows new ones", async () => {
  const t = box.current;
  t.show({ file: example("interactive") });
  const v = t.viewer();
  const s = await v.until("Pick a database");
  expect(s).toContain("Which one should I wire up?");
  expect(t.show({ file: example("layout") }).out).toContain("open viewer");
  expect(await v.until("Weekly status")).toContain("2/2");
});

test("the viewer asks the terminal for the alternate screen, SGR mouse and a hidden cursor", async () => {
  const t = box.current;
  t.show({ file: example("layout") });
  const v = t.viewer();
  await v.until("Weekly status");
  expect(v.modes()).toEqual({ mouse: true, alternate: true, cursor: false });
});

test("q ends the process with 0 and restores every terminal mode", async () => {
  const t = box.current;
  t.show({ file: example("layout") });
  const v = t.viewer();
  await v.until("Weekly status");
  v.keys("q");
  expect(await v.exit()).toBe(0);
  expect(v.modes()).toEqual({ mouse: false, alternate: false, cursor: true });
  expect(v.screen()).not.toContain("Weekly status");
  v.paste("PASTED");
  const s = await v.until("PASTED");
  expect(s).not.toContain("[200~");
  expect(t.viewers()).toEqual([]);
  expect(t.show({ file: example("code") }).out).toContain("no viewer is open");
});

test("the probes detect a program that leaves the modes on", async () => {
  const p = box.current.pane(`printf '\\033[?1003h\\033[?1006h\\033[?2004h'; cat -v`, 40, 5);
  await Bun.sleep(200);
  p.paste("X");
  const s = await p.until("X");
  expect(p.modes().mouse).toBe(true);
  expect(s).toContain("^[[200~X");
});

for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"] as const) {
  test(`${sig} restores the terminal and releases its viewer file`, async () => {
    const t = box.current;
    t.show({ file: example("layout") });
    const v = t.viewer();
    await v.until("Weekly status");
    v.signal(sig);
    await v.exit();
    expect(v.modes()).toEqual({ mouse: false, alternate: false, cursor: true });
    expect(t.viewers()).toEqual([]);
  });
}

test("an error nothing catches exits 1 and still restores the terminal", async () => {
  const t = box.current;
  const v = t.viewer({ args: ["--session", "crash"] });
  await v.until("No document yet");
  expect(v.modes().mouse).toBe(true);
  // A doc that fails to draw no longer ends the viewer (ADR 0048), so the error is its docs directory turning into a file.
  const docs = join(t.home, "crash", "docs");
  rmSync(docs, { recursive: true });
  writeFileSync(docs, "");
  expect(await v.exit()).toBe(1);
  expect(v.modes()).toEqual({ mouse: false, alternate: false, cursor: true });
  v.paste("AFTERCRASH");
  expect(await v.until("AFTERCRASH")).not.toContain("[200~");
  expect(t.viewers()).toEqual([]);
});

test("PAIRTTY_MOUSE=0 leaves the mouse to the terminal", async () => {
  const t = box.current;
  t.show({ file: example("layout") });
  const v = t.viewer({ env: { PAIRTTY_MOUSE: "0" } });
  await v.until("Weekly status");
  expect(v.modes().mouse).toBe(false);
});

test("PAIRTTY_TRACE names a file that gets the time of the first paint of a doc, once", async () => {
  const t = box.current;
  const trace = join(t.home, "trace.txt");
  const v = t.viewer({ env: { PAIRTTY_TRACE: trace } });
  await v.until("No document yet");
  expect(existsSync(trace)).toBe(false);
  t.show({ source: `root = Text("first doc")` });
  await v.until("first doc");
  t.show({ source: `root = Text("second doc")` });
  await v.until("second doc");
  expect(readFileSync(trace, "utf8")).toMatch(/^first-paint-ms \d+\.\d\n$/);
});
