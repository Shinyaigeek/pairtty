import { expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { example, useSandbox } from "../src/harness.ts";

const box = useSandbox();

test("show without a viewer stores the doc, says so, and starts nothing", () => {
  const t = box.current;
  const r = t.show({ file: example("interactive") });
  expect(r.out).toContain("no viewer is open");
  expect(existsSync(join(t.home, "viewer.json"))).toBe(false);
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
  expect(existsSync(join(t.home, "viewer.json"))).toBe(false);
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
  test(`${sig} restores the terminal and releases viewer.json`, async () => {
    const t = box.current;
    t.show({ file: example("layout") });
    const v = t.viewer();
    await v.until("Weekly status");
    v.signal(sig);
    await v.exit();
    expect(v.modes()).toEqual({ mouse: false, alternate: false, cursor: true });
    expect(existsSync(join(t.home, "viewer.json"))).toBe(false);
  });
}

test("a doc that crashes rendering exits 1 and still restores the terminal", async () => {
  const t = box.current;
  const v = t.viewer({ args: ["--session", "crash"] });
  await v.until("No document yet");
  expect(v.modes().mouse).toBe(true);
  writeFileSync(
    join(t.home, "crash", "docs", "zzzzzzzzz-crash.json"),
    JSON.stringify({ id: "zzzzzzzzz-crash", channel: "crash", source: "root = Nope()", baseDir: "/", createdAt: new Date().toISOString() }),
  );
  expect(await v.exit()).toBe(1);
  expect(v.modes()).toEqual({ mouse: false, alternate: false, cursor: true });
  v.paste("AFTERCRASH");
  expect(await v.until("AFTERCRASH")).not.toContain("[200~");
  expect(existsSync(join(t.home, "viewer.json"))).toBe(false);
});

test("PAIRTTY_MOUSE=0 leaves the mouse to the terminal", async () => {
  const t = box.current;
  t.show({ file: example("layout") });
  const v = t.viewer({ env: { PAIRTTY_MOUSE: "0" } });
  await v.until("Weekly status");
  expect(v.modes().mouse).toBe(false);
});
