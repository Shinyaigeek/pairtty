import { expect, test } from "bun:test";
import { appendFileSync, existsSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { useSandbox, type Sandbox, type Viewer } from "../src/harness.ts";

const box = useSandbox();
const RACE_ROUNDS = 16;
const WAITERS_BLOCKED_MS = 200;

const STACK_TRACE = /^\s+at .*:\d+:\d+\)?$|^Bun v\d/m;
const RESTORED = { mouse: false, alternate: false, cursor: true };

const docFile = (t: Sandbox, id: string, session = "agent-a") => join(t.home, session, "docs", `${id}.json`);
const ask = (text: string) => ({ docId: "d1", kind: "ask", text, at: "2026-11-04T11:29:16.216Z" });
const items = (out: string) =>
  out
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

const deadPid = () => Bun.spawnSync(["true"]).pid;

const quitsClean = async (v: Viewer) => {
  v.keys("q");
  expect(await v.exit()).toBe(0);
  expect(v.modes()).toEqual(RESTORED);
};

test("a viewer file naming a dead pid counts as no viewer, for show and render_ui, and is removed", async () => {
  const t = box.current;
  const pid = deadPid();
  t.file(`viewers/${pid}.json`, JSON.stringify({ pid, session: "agent-a" }));
  expect(t.show({ source: `root = Text("one")` }).out).toContain("no viewer is open");
  expect(t.viewers()).toEqual([]);
  t.file(`viewers/${pid}.json`, JSON.stringify({ pid, session: "agent-a" }));
  expect((await t.mcp().tool("render_ui", { source: `root = Text("two")` })).text).toContain("No viewer is running");
});

test("a viewer file that is not JSON counts as no viewer", () => {
  const t = box.current;
  t.file("viewers/1.json", "{ not json");
  expect(t.show({ source: `root = Text("one")` }).out).toContain("no viewer is open");
});

test("a viewer killed outright leaves a stale viewer file that counts as none, and the next viewer takes over", async () => {
  const t = box.current;
  t.show({ source: `root = Text("first doc")` });
  const killed = t.viewer();
  await killed.until("first doc");
  process.kill(t.viewers()[0]!.pid, "SIGKILL");
  expect(await killed.exit()).toBe(137);
  expect(t.viewers()).toHaveLength(1);
  expect(t.show({ source: `root = Text("second doc")` }).out).toContain("no viewer is open");

  const next = t.viewer();
  await next.until("second doc");
  expect(t.show({ source: `root = Text("third doc")` }).out).toContain("open viewer");
  await next.until("third doc");
  await quitsClean(next);
});

for (const [first, second] of [
  [0, 1],
  [1, 0],
] as const) {
  test(`two viewers on one session both draw; quitting viewer ${first + 1} leaves its terminal right and the other running`, async () => {
    const t = box.current;
    t.show({ source: `root = Text("shared doc")` });
    const viewers = [t.viewer(), t.viewer()];
    await viewers[0]!.until("shared doc");
    await viewers[1]!.until("shared doc");

    t.show({ source: `root = Text("for both")` });
    await viewers[0]!.until("for both");
    await viewers[1]!.until("for both");

    await quitsClean(viewers[first]!);

    t.show({ source: `root = Text("after one left")` });
    await viewers[second]!.until("after one left");
    expect(viewers[second]!.modes().mouse).toBe(true);

    await quitsClean(viewers[second]!);
  });
}

for (const [what, content] of [
  ["truncated JSON", `{"id":"`],
  ["an empty file", ""],
  ["the JSON value null", "null"],
  ["an empty object", "{}"],
  ["a list", "[]"],
] as const) {
  test(`a viewer opening on a doc file holding ${what} stays up and draws the next doc`, async () => {
    const t = box.current;
    t.show({ source: `root = Text("about to be corrupted")` });
    writeFileSync(docFile(t, t.docIds()[0]!), content);
    const v = t.viewer();
    await v.until("pairtty");
    t.show({ source: `root = Text("a good doc")` });
    await v.until("a good doc");
    expect(v.modes().mouse).toBe(true);
    await quitsClean(v);
  });
}

test("a doc file with the right id but no other fields does not crash a viewer opening on it", async () => {
  const t = box.current;
  t.show({ source: `root = Text("about to lose its fields")` });
  const [id] = t.docIds();
  writeFileSync(docFile(t, id!), JSON.stringify({ id }));
  const v = t.viewer();
  const crashed = await v.until("VIEWER-EXITED", 3000).catch(() => null);
  expect(crashed).toBeNull();
  t.show({ source: `root = Text("a good doc")` });
  await v.until("a good doc");
});

test("browsing history over a corrupt doc does not crash the open viewer", async () => {
  const t = box.current;
  t.show({ source: `root = Text("older doc")` });
  t.show({ source: `root = Text("newer doc")` });
  const [older] = t.docIds();
  const v = t.viewer();
  await v.until("newer doc");
  writeFileSync(docFile(t, older!), "{ torn");
  v.keys("[");
  await v.until("1/2");
  v.keys("]");
  await v.until("2/2");
  t.show({ source: `root = Text("newest doc")` });
  await v.until("newest doc");
  await quitsClean(v);
});

test("a corrupt doc dropped into docs/ while a viewer is open does not crash it", async () => {
  const t = box.current;
  t.show({ source: `root = Text("older doc")` });
  const [older] = t.docIds();
  const v = t.viewer();
  await v.until("older doc");
  writeFileSync(docFile(t, `${older}-torn`), `{"id":`);
  await v.until("2/2");
  t.show({ source: `root = Text("newest doc")` });
  await v.until("newest doc");
  await quitsClean(v);
});

test("a corrupt doc does not stop show from storing the next one", () => {
  const t = box.current;
  t.show({ source: `root = Text("one")` });
  writeFileSync(docFile(t, t.docIds()[0]!), "{ torn");
  t.show({ source: `root = Text("two")` });
  expect(t.docIds()).toHaveLength(2);
});

test("a corrupt meta.json does not stop a viewer", async () => {
  const t = box.current;
  t.show({ source: `root = Text("still fine")` });
  writeFileSync(join(t.home, "agent-a", "meta.json"), "{ torn");
  const v = t.viewer();
  await v.until("still fine");
  await quitsClean(v);
});

test("a corrupt cursor does not crash feedback or lose an item", () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("one"));
  t.file("agent-a/cursor", "not a number");
  const r = t.cli(["feedback"]);
  expect(r.code).toBe(0);
  expect(items(r.out)).toEqual([ask("one")]);
});

test("a malformed line in feedback.jsonl does not crash feedback or hide the valid items around it", () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("before"));
  appendFileSync(join(t.home, "agent-a", "feedback.jsonl"), "{ torn line\n");
  t.appendFeedback("agent-a", ask("after"));
  const r = t.cli(["feedback"]);
  expect(r.err).not.toMatch(STACK_TRACE);
  expect(items(r.out)).toEqual([ask("before"), ask("after")]);
});

test("a malformed line in feedback.jsonl does not crash a blocked feedback --wait", async () => {
  const t = box.current;
  const waiter = t.cliAsync(["feedback", "--wait", "--timeout", "10"]);
  t.file("agent-a/feedback.jsonl", "{ torn line\n");
  t.appendFeedback("agent-a", ask("after"));
  const r = await waiter;
  expect(r.err).not.toMatch(STACK_TRACE);
  expect(r.code).toBe(0);
  expect(items(r.out)).toEqual([ask("after")]);
});

test("a malformed line in feedback.jsonl does not kill the MCP server", async () => {
  const t = box.current;
  const m = t.mcp();
  t.file("agent-a/feedback.jsonl", "{ torn line\n");
  await m.request("tools/call", { name: "await_feedback", arguments: { timeout_s: 1 } });
  expect((await m.request("ping")).result).toEqual({});
});

test("a line still being written is not delivered until it is complete, and then only once", () => {
  const t = box.current;
  const whole = JSON.stringify(ask("whole"));
  t.file("agent-a/feedback.jsonl", whole.slice(0, 10));
  const partial = t.cli(["feedback"]);
  expect(partial.code).toBe(0);
  expect(partial.out).toBe("");
  appendFileSync(join(t.home, "agent-a", "feedback.jsonl"), `${whole.slice(10)}\n`);
  expect(items(t.cli(["feedback"]).out)).toEqual([ask("whole")]);
  expect(t.cli(["feedback"]).out).toBe("");
});

test("20 concurrent shows from several sessions are all stored, and a viewer ends on the newest of its session", async () => {
  const t = box.current;
  const sessions = ["s0", "s1", "s2", "s3"];
  const v = t.viewer({ args: ["--session", "s0"] });
  await v.until("No document yet");

  const runs = sessions.flatMap((s) =>
    Array.from({ length: 5 }, async (_, i) => {
      const label = `doc-${s}-${i}`;
      const r = await t.cliAsync(["show", "--session", s, t.file(`src/${label}.oui`, `root = Text("${label}")`)]);
      return { label, ...r };
    }),
  );
  const results = await Promise.all(runs);
  for (const r of results) expect(`${r.label} ${r.code} ${r.err}`).toBe(`${r.label} 0 `);
  expect(t.sessions()).toEqual(sessions);
  for (const s of sessions) {
    expect(readdirSync(join(t.home, s, "docs"))).toHaveLength(5);
    expect(new Set(t.docIds(s)).size).toBe(5);
  }

  const newest = t.docIds("s0").at(-1)!;
  const expected = results.find((r) => r.out.includes(newest))!.label;
  await v.until((s) => s.includes(expected) && s.includes("5/5"));
  expect(v.modes().mouse).toBe(true);
});

test("items landing around a blocked feedback --wait are each delivered once and in order, by it or the next read", async () => {
  const t = box.current;
  const waiter = t.cliAsync(["feedback", "--wait", "--timeout", "10"]);
  t.appendFeedback("agent-a", ask("one"));
  t.appendFeedback("agent-a", ask("two"));
  const r = await waiter;
  const rest = t.feedback();
  expect([...items(r.out), ...rest]).toEqual([ask("one"), ask("two")]);
});

test("a blocked feedback --wait in several processes delivers an item once", async () => {
  const t = box.current;
  const WAITERS = 8;
  for (let round = 0; round < RACE_ROUNDS; round++) {
    const session = `race-${round}`;
    const waiters = Array.from({ length: WAITERS }, () => t.cliAsync(["feedback", "--session", session, "--wait", "--timeout", "0.5"]));
    await Bun.sleep(WAITERS_BLOCKED_MS);
    t.appendFeedback(session, ask("once"));
    const results = await Promise.all(waiters);
    expect(results.flatMap((r) => items(r.out))).toEqual([ask("once")]);
    expect(results.filter((r) => r.code === 2)).toHaveLength(WAITERS - 1);
  }
}, 60_000);

test("a doc of 2000 rows scrolls by the documented steps, reaches both ends, and quits", async () => {
  const t = box.current;
  const rows = Array.from({ length: 2000 }, (_, i) => `row ${String(i + 1).padStart(4, "0")}`);
  t.show({ source: `title = "Long"\nroot = List(${JSON.stringify(rows)})` });
  const v = t.viewer();
  await v.until("row 0001");
  const top = () => Number(/row (\d{4})/.exec(v.screen())?.[1]);
  const scrollsTo = (n: number) => v.until((s) => Number(/row (\d{4})/.exec(s)?.[1]) === n);

  v.keys("j");
  await scrollsTo(2);
  v.keys("k");
  await scrollsTo(1);
  v.wheel("down");
  await scrollsTo(4);
  v.wheel("up");
  await scrollsTo(1);
  v.keys("NPage");
  await v.until((s) => !s.includes("row 0001") && s.includes("row 00"));
  const paged = top();
  expect(paged).toBeGreaterThan(20);
  v.keys("PPage");
  await scrollsTo(1);

  v.keys("G");
  const bottom = await v.until("row 2000");
  expect(bottom).not.toContain("row 0001");
  v.keys("g");
  const head = await v.until("row 0001");
  expect(head).not.toContain("row 2000");

  await quitsClean(v);
});

test("clear while a viewer is on the session empties the screen, and the next doc still appears", async () => {
  const t = box.current;
  t.show({ source: `root = Text("doomed doc")` });
  const v = t.viewer();
  await v.until("doomed doc");
  expect(t.cli(["clear"]).code).toBe(0);
  const s = await v.until("No document yet");
  expect(s).not.toContain("doomed doc");
  t.show({ source: `root = Text("after the clear")` });
  await v.until("after the clear");
  await quitsClean(v);
});

test("a question asked after a clear and a new doc reaches the agent, not the deleted cursor", async () => {
  const t = box.current;
  t.show({ source: `root = Text("doomed doc")` });
  t.appendFeedback("agent-a", ask("consumed before the clear"));
  expect(t.feedback()).toHaveLength(1);
  const v = t.viewer();
  await v.until("doomed doc");
  t.cli(["clear"]);
  await v.until("No document yet");
  t.show({ source: `root = Text("after the clear")` });
  await v.until("after the clear");
  v.keys("a");
  await v.until("Enter send");
  v.type("hi");
  v.keys("Enter");
  expect(await t.nextFeedback()).toMatchObject({ docId: t.docIds()[0], kind: "ask", text: "hi" });
});

test("the whole session directory deleted under a viewer does not crash it, and the next doc still appears", async () => {
  const t = box.current;
  t.show({ source: `root = Text("doomed doc")` });
  const v = t.viewer();
  await v.until("doomed doc");
  rmSync(join(t.home, "agent-a"), { recursive: true, force: true });
  await v.until("No document yet");
  t.show({ source: `root = Text("after the rm")` });
  await v.until("after the rm");
  await quitsClean(v);
});

test("a pinned viewer started before any doc exists picks up the first doc", async () => {
  const t = box.current;
  const v = t.viewer();
  await v.until("No document yet");
  expect(t.show({ source: `root = Text("the first doc")` }).out).toContain("open viewer");
  await v.until("the first doc");
});

test("an unpinned viewer started before any doc exists adopts the first session to draw", async () => {
  const t = box.current;
  const v = t.viewer({ env: { PAIRTTY_SESSION: undefined } });
  await v.until("No document yet");
  t.show({ source: `root = Text("first from agent-z")` }, { session: "agent-z" });
  const s = await v.until("first from agent-z");
  expect(s).toContain("agent-z");
  v.keys("a");
  await v.until("Enter send");
  v.type("hello z");
  v.keys("Enter");
  expect(await t.nextFeedback(5, "agent-z")).toMatchObject({ kind: "ask", text: "hello z" });
});

for (const [name, fields] of [
  ["no createdAt", {}],
  ["a title that is not a string", { title: 5, createdAt: "2026-01-01T00:00:00.000Z" }],
] as const) {
  test(`a doc with ${name} does not crash a viewer opening on it`, async () => {
    const t = box.current;
    t.show({ source: `root = Text("about to change")` });
    const [id] = t.docIds();
    writeFileSync(docFile(t, id!), JSON.stringify({ id, source: `root = Text("about to change")`, baseDir: "/", ...fields }));
    const v = t.viewer();
    expect(await v.until("VIEWER-EXITED", 3000).catch(() => null)).toBeNull();
  });
}

test("a malformed feedback line is reported once per process, however often it is read", async () => {
  const t = box.current;
  t.file("agent-a/feedback.jsonl", "{ torn line\n");
  const warnings = (r: { err: string }) => r.err.split("\n").filter((l) => l.includes("torn line")).length;
  expect(warnings(await t.cliAsync(["feedback", "--wait", "--peek", "--timeout", "0.5"]))).toBe(1);
  expect(warnings(t.cli(["feedback"]))).toBe(1);
});

test("a cursor lock left by a dead process delays readers but does not stop them", () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("after the crash"));
  const lock = t.file("agent-a/cursor.lock", "");
  const old = new Date(Date.now() - 60_000);
  utimesSync(lock, old, old);
  expect(items(t.cli(["feedback"]).out)).toEqual([ask("after the crash")]);
});

test("a consuming read releases the cursor lock", () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("one"));
  expect(items(t.cli(["feedback"]).out)).toEqual([ask("one")]);
  expect(existsSync(join(t.home, "agent-a", "cursor.lock"))).toBe(false);
});

test.failing("a stored doc that does not render is shown as an error, and the viewer starts on it and keeps running", async () => {
  const t = box.current;
  t.show({ source: `root = Text("older doc")` });
  const id = `${t.docIds()[0]}-other`;
  const doc = { id, session: "agent-a", source: `root = Table("not columns")`, baseDir: "/", createdAt: new Date().toISOString() };
  writeFileSync(docFile(t, id), JSON.stringify(doc));
  const v = t.viewer();
  const screen = await v.until(/could not be drawn|VIEWER-EXITED/);
  expect(screen).not.toContain("VIEWER-EXITED");
  expect(screen).toContain("This doc could not be drawn");
  expect(screen).toContain('field "/columns" expects array but got string');
  expect(screen).not.toMatch(STACK_TRACE);

  v.keys("[");
  await v.until("older doc");
  v.keys("]");
  await v.until("could not be drawn");
  t.show({ source: `root = Text("the next doc")` });
  await v.until("the next doc");
  await quitsClean(v);
});
