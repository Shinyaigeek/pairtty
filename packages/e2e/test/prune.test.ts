import { expect, test } from "bun:test";
import { chmodSync, existsSync, readdirSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { useSandbox, type Sandbox } from "../src/harness.ts";

const box = useSandbox();
const DAY = 86_400_000;
const SRC = `root = Text("hello")`;

function backdate(t: Sandbox, session: string, days: number) {
  const dir = join(t.home, session);
  const when = new Date(Date.now() - days * DAY);
  const files = [...readdirSync(join(dir, "docs")).map((f) => join("docs", f)), "feedback.jsonl", "meta.json"];
  for (const f of files) if (existsSync(join(dir, f))) utimesSync(join(dir, f), when, when);
}

const drawn = (t: Sandbox, session: string, days = 0) => {
  t.show({ source: SRC }, { session });
  if (days) backdate(t, session, days);
};

async function deadPid(): Promise<number> {
  const p = Bun.spawn(["true"]);
  await p.exited;
  return p.pid;
}

async function until(what: string, check: () => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(25);
  }
}

test("prune removes idle sessions and old docs, keeps what is in use, and a second run removes nothing", async () => {
  const t = box.current;
  const dead = `claude-${await deadPid()}`;
  const running = `claude-${process.pid}`;
  drawn(t, "stale", 10);
  drawn(t, dead, 10);
  drawn(t, running, 10);
  drawn(t, "fresh", 10);
  drawn(t, "fresh");
  drawn(t, "agent-a", 10);
  t.appendFeedback("agent-a", { docId: t.docIds("agent-a")[0], kind: "ask", text: "still there?", at: "2026-11-04T11:29:16.216Z" });
  backdate(t, "agent-a", 10);
  drawn(t, "watched", 10);
  const v = t.viewer({ args: ["--session", "watched"] });
  await v.until("hello");
  await until("the viewer's record", () => t.viewers().some((r) => r.session === "watched"));
  const before = t.sessions();

  const dry = t.cli(["prune", "--dry-run"]);
  expect(dry.code).toBe(0);
  expect(dry.out.split("\n").filter(Boolean).sort()).toEqual(
    [
      `would remove session ${dead} (1 doc)`,
      "would remove session stale (1 doc)",
      "would remove 1 doc from session fresh",
      `would remove 1 doc from session ${running}`,
    ].sort(),
  );
  expect(t.sessions()).toEqual(before);

  const r = t.cli(["prune"]);
  expect(r.code).toBe(0);
  expect(r.out).toBe(dry.out.replaceAll("would remove", "removed"));
  expect(t.sessions()).toEqual(["agent-a", "fresh", "watched"].sort());
  expect(existsSync(join(t.home, "stale"))).toBe(false);
  expect(t.docIds("fresh")).toHaveLength(1);
  expect(t.docIds(running)).toEqual([]);
  expect(t.cli(["feedback", "--peek"]).out).toContain("still there?");

  const again = t.cli(["prune"]);
  expect(again.code).toBe(0);
  expect(again.out).toBe("no session or doc is idle for longer than 7d\n");
});

test("--older-than takes 30m, 12h or 7d, and anything else is an error", () => {
  const t = box.current;
  drawn(t, "stale", 1);
  expect(t.cli(["prune", "--older-than", "2d"]).out).toBe("no session or doc is idle for longer than 2d\n");
  expect(t.cli(["prune", "--older-than=12h"]).out).toBe("removed session stale (1 doc)\n");
  const bad = t.cli(["prune", "--older-than", "1w"]);
  expect(bad.code).toBe(1);
  expect(bad.err).toBe("pairtty: --older-than needs a duration like 30m, 12h or 7d, got 1w\n");
});

test("show prunes at most once a day, after storing its doc, and the marker file says when it last did", async () => {
  const t = box.current;
  const env = { PAIRTTY_PRUNE: undefined };
  const marker = join(t.home, "last-prune");
  drawn(t, "stale", 10);

  expect(t.cli(["show", "-"], { stdin: SRC, env }).code).toBe(0);
  expect(existsSync(marker)).toBe(true);
  await until("the first show's prune", () => !existsSync(join(t.home, "stale")));
  expect(t.docIds()).toHaveLength(1);

  drawn(t, "stale", 10);
  const stamp = statSync(marker).mtimeMs;
  expect(t.cli(["show", "-"], { stdin: SRC, env }).code).toBe(0);
  expect(statSync(marker).mtimeMs).toBe(stamp);

  const yesterday = new Date(Date.now() - DAY - 60_000);
  utimesSync(marker, yesterday, yesterday);
  expect(t.cli(["show", "-"], { stdin: SRC, env }).code).toBe(0);
  await until("the prune a day later", () => !existsSync(join(t.home, "stale")));
});

test("render_ui runs the same daily prune", async () => {
  const t = box.current;
  drawn(t, "stale", 10);
  const mcp = t.mcp({ env: { PAIRTTY_PRUNE: undefined } });
  await mcp.request("initialize", {});
  const r = await mcp.tool("render_ui", { source: SRC });
  expect(r.isError).toBe(false);
  await until("render_ui's prune", () => !existsSync(join(t.home, "stale")));
  expect(t.docIds()).toHaveLength(1);
});

test("PAIRTTY_PRUNE=0 and prune = false in the config turn the daily prune off", () => {
  const t = box.current;
  const marker = join(t.home, "last-prune");
  t.show({ source: SRC });
  expect(existsSync(marker)).toBe(false);
  t.file("config.toml", "[store]\nprune = false\n");
  expect(t.cli(["show", "-"], { stdin: SRC, env: { PAIRTTY_PRUNE: undefined } }).code).toBe(0);
  expect(existsSync(marker)).toBe(false);
});

test("prune with no --older-than uses the duration the config gives", () => {
  const t = box.current;
  drawn(t, "stale", 1);
  expect(t.cli(["prune", "--dry-run"]).out).toBe("no session or doc is idle for longer than 7d\n");
  t.file("config.toml", `[store]\nprune = "12h"\n`);
  expect(t.cli(["prune", "--dry-run"]).out).toBe("would remove session stale (1 doc)\n");
  expect(t.cli(["prune", "--older-than", "2d"]).out).toBe("no session or doc is idle for longer than 2d\n");
  expect(t.cli(["prune"]).out).toBe("removed session stale (1 doc)\n");
  expect(t.cli(["prune"]).out).toBe("no session or doc is idle for longer than 12h\n");
});

test("prune leaves alone every directory in the home that pairtty did not write", () => {
  const t = box.current;
  drawn(t, "stale", 10);
  const foreign = {
    "notes/docs/todo.json": "mine",
    "broken-meta/meta.json": "{",
    "broken-meta/docs/a.json": "{}",
    "other-meta/meta.json": `{"cwd":"/","owner":"someone else"}`,
    "other-meta/docs/a.json": "{}",
    "not a session!/meta.json": `{"cwd":"/"}`,
    "not a session!/docs/a.json": "{}",
  };
  const old = new Date(Date.now() - 10 * DAY);
  for (const [rel, content] of Object.entries(foreign)) utimesSync(t.file(rel, content), old, old);
  const r = t.cli(["prune"]);
  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(r.out).toBe("removed session stale (1 doc)\n");
  for (const rel of Object.keys(foreign)) expect(existsSync(join(t.home, rel))).toBe(true);
});

test("prune in a home that does not exist yet removes nothing and creates nothing", () => {
  const t = box.current;
  const home = join(t.home, "not-made-yet");
  const r = t.cli(["prune"], { env: { PAIRTTY_HOME: home } });
  expect(r.code).toBe(0);
  expect(r.out).toBe("no session or doc is idle for longer than 7d\n");
  expect(existsSync(home)).toBe(false);
});

test.skipIf(process.getuid!() === 0)("a session prune cannot delete is reported by name, and the others still go", () => {
  const t = box.current;
  drawn(t, "stale", 10);
  drawn(t, "locked", 10);
  const docs = join(t.home, "locked", "docs");
  chmodSync(docs, 0o555);
  try {
    const r = t.cli(["prune"]);
    expect(r.code).toBe(0);
    expect(r.err).toBe("pairtty: could not prune session locked: EACCES\n");
    expect(r.out).toBe("removed session stale (1 doc)\n");
    expect(readdirSync(docs)).toHaveLength(1);
  } finally {
    chmodSync(docs, 0o755);
  }
});
