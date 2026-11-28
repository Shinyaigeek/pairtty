import { expect, test } from "bun:test";
import { example, useSandbox, type Pane, type Sandbox } from "../src/harness.ts";

const box = useSandbox();
const WAITER_FOUND_NOTHING_MS = 500;

const THREE = `root = Stack([alpha, bravo, charlie])
alpha = Text("alpha text")
bravo = Text("bravo text")
charlie = Text("charlie text")`;

const FEEDBACK_AT = expect.any(String);

function draw(t: Sandbox, doc: { source: string } | { file: string }) {
  const before = t.docIds();
  t.show(doc);
  return t.docIds().find((id) => !before.includes(id))!;
}

const marked = (screen: string) =>
  screen
    .split("\n")
    .filter((l) => l.startsWith("▌"))
    .map((l) => l.slice(1).replace("💬", "").trim());

async function tabTo(v: Pane, text: string) {
  for (let i = 0; i < 12; i++) {
    const before = marked(v.screen()).join("\n");
    v.keys("Tab");
    const s = await v.until((x) => marked(x).join("\n") !== before);
    if (marked(s).some((l) => l.includes(text))) return;
  }
  throw new Error(`Tab never reached "${text}"\n${v.screen()}`);
}

const caretShown = (v: Pane) => v.until(() => v.modes().cursor);

test("Tab walks the statements in order, marking one at a time, and wraps from last to first", async () => {
  const t = box.current;
  t.show({ source: THREE });
  const v = t.viewer();
  const s0 = await v.until("charlie text");
  expect(marked(s0)).toEqual([]);
  for (const name of ["alpha", "bravo", "charlie", "alpha"]) {
    const before = marked(v.screen());
    v.keys("Tab");
    const s = await v.until((x) => marked(x).join() !== before.join());
    expect(marked(s)).toEqual([`${name} text`]);
  }
});

test("Shift-Tab walks backwards and wraps from first to last", async () => {
  const t = box.current;
  t.show({ source: THREE });
  const v = t.viewer();
  await v.until("charlie text");
  v.keys("Tab");
  await v.until((x) => marked(x)[0] === "alpha text");
  for (const name of ["charlie", "bravo", "alpha"]) {
    v.keys("BTab");
    const s = await v.until((x) => marked(x)[0] === `${name} text`);
    expect(marked(s)).toEqual([`${name} text`]);
  }
});

test("the gutter marks every row of a focused block", async () => {
  const t = box.current;
  t.show({ source: `root = Stack([before, rows, after])\nbefore = Text("before")\nrows = List(["row one", "row two", "row three"])\nafter = Text("after")` });
  const v = t.viewer();
  await v.until("after");
  v.keys("Tab");
  await v.until((x) => marked(x)[0] === "before");
  v.keys("Tab");
  const s = await v.until((x) => marked(x).length === 3);
  const rows = marked(s);
  expect(rows[0]).toContain("row one");
  expect(rows[1]).toContain("row two");
  expect(rows[2]).toContain("row three");
});

test("Esc removes the focus and the next c comments on root, not on the old focus", async () => {
  const t = box.current;
  const id = draw(t, { source: THREE });
  const v = t.viewer();
  await v.until("charlie text");
  v.keys("Tab");
  await v.until("▌");
  v.keys("Escape");
  await v.until((x) => marked(x).length === 0);
  v.keys("c");
  await caretShown(v);
  v.type("whole doc");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toEqual({
    docId: id,
    statementId: "root",
    statement: "root = Stack([alpha, bravo, charlie])",
    kind: "comment",
    text: "whole doc",
    at: FEEDBACK_AT,
  });
});

test("Tab stops at the statements inside Stack and Row, never at the containers themselves", async () => {
  const t = box.current;
  t.show({
    source: `root = Stack([top, column, columns, tail])
top = Text("top text")
column = Stack([left, right])
left = Text("left text")
right = Text("right text")
columns = Row([one, two])
one = Text("one text")
two = Text("two text")
tail = Text("tail text")`,
  });
  const v = t.viewer();
  await v.until("tail text");
  const order = ["top", "left", "right", "one", "two", "tail", "top"];
  const stops: string[] = [];
  for (const expected of order) {
    v.keys("Tab");
    await v.until("▌");
    v.keys("c");
    await caretShown(v);
    v.type("x");
    v.keys("Enter");
    const fb = await t.onlyFeedback();
    stops.push(fb.statementId);
    expect(fb.statementId).toBe(expected);
  }
  expect(stops).toEqual(order);
});

test("c comments on the focused statement, wide text intact", async () => {
  const t = box.current;
  const id = draw(t, { file: example("interactive") });
  const v = t.viewer();
  await v.until("Pick a database");
  v.keys("Tab");
  const s = await v.until("▌");
  expect(marked(s).join(" ")).toContain("session data");
  v.keys("c");
  await caretShown(v);
  v.type("ｈｅｒｅ 2k writes/s ｉｓ ａｃｔｕａｌｌｙ 5k");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toEqual({
    docId: id,
    statementId: "context",
    statement: 'context = Text("I need a store for **session data**: ~2k writes/s, 24h TTL, losing a few seconds on crash is fine.")',
    kind: "comment",
    text: "ｈｅｒｅ 2k writes/s ｉｓ ａｃｔｕａｌｌｙ 5k",
    title: "Pick a database",
    at: FEEDBACK_AT,
  });
});

test("c with nothing focused comments on root", async () => {
  const t = box.current;
  const id = draw(t, { source: THREE });
  const v = t.viewer();
  await v.until("charlie text");
  v.keys("c");
  await caretShown(v);
  v.type("the whole thing");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toEqual({
    docId: id,
    statementId: "root",
    statement: "root = Stack([alpha, bravo, charlie])",
    kind: "comment",
    text: "the whole thing",
    at: FEEDBACK_AT,
  });
});

test("c on a focused Choice comments on it instead of answering it", async () => {
  const t = box.current;
  const id = draw(t, { source: `root = Stack([note, pick])\nnote = Text("note")\npick = Choice("Which?", ["Red", "Blue"])` });
  const v = t.viewer();
  await v.until("Which?");
  await tabTo(v, "Which?");
  v.keys("c");
  await caretShown(v);
  v.type("neither");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toEqual({
    docId: id,
    statementId: "pick",
    statement: 'pick = Choice("Which?", ["Red", "Blue"])',
    kind: "comment",
    text: "neither",
    at: FEEDBACK_AT,
  });
});

test("a comment made on an older doc comes back with that doc's id", async () => {
  const t = box.current;
  const older = draw(t, { source: `root = Text("older doc")` });
  const newer = draw(t, { source: `root = Text("newer doc")` });
  expect(older).not.toBe(newer);
  const v = t.viewer();
  await v.until("newer doc");
  v.keys("[");
  await v.until("older doc");
  v.keys("c");
  await caretShown(v);
  v.type("about the old one");
  v.keys("Enter");
  expect((await t.onlyFeedback()).docId).toBe(older);
});

test("a asks a free-form question: no statementId, and a blocked feedback --wait wakes with it", async () => {
  const t = box.current;
  const id = draw(t, { file: example("interactive") });
  const v = t.viewer();
  await v.until("Pick a database");
  const waiter = t.cliAsync(["feedback", "--wait", "--timeout", "10"]);
  const early = await Promise.race([waiter.then(() => "returned"), Bun.sleep(WAITER_FOUND_NOTHING_MS).then(() => "blocked")]);
  expect(early).toBe("blocked");
  v.keys("a");
  await caretShown(v);
  v.type("why not both?");
  v.keys("Enter");
  const r = await waiter;
  expect(r.code).toBe(0);
  expect(JSON.parse(r.out.trim())).toEqual({ docId: id, kind: "ask", text: "why not both?", title: "Pick a database", at: FEEDBACK_AT });
});

test("Choice: arrows move and Enter sends the option under the cursor", async () => {
  const t = box.current;
  const id = draw(t, { file: example("interactive") });
  const v = t.viewer();
  await v.until("Pick a database");
  await tabTo(v, "Which one should I wire up?");
  v.keys("Down", "Down", "Enter");
  const s = await v.until("✓ sent: Let me think");
  expect(s).toContain("✓ sent: Let me think");
  expect(await t.onlyFeedback()).toEqual({
    docId: id,
    statementId: "pick_db",
    statement: 'pick_db = Choice("Which one should I wire up?", ["Redis", "Postgres", "Let me think"])',
    kind: "choice",
    value: ["Let me think"],
    title: "Pick a database",
    at: FEEDBACK_AT,
  });
});

test("Choice: Up moves back up", async () => {
  const t = box.current;
  t.show({ source: `root = Choice("Which?", ["Red", "Green", "Blue"])` });
  const v = t.viewer();
  await v.until("Which?");
  v.keys("Tab");
  await v.until("▌");
  v.keys("Down", "Down", "Up", "Enter");
  expect((await t.onlyFeedback()).value).toEqual(["Green"]);
});

test("Choice: space selects, and Enter sends the selected option rather than the one under the cursor", async () => {
  const t = box.current;
  t.show({ source: `root = Choice("Which?", ["Red", "Green", "Blue"])` });
  const v = t.viewer();
  await v.until("Which?");
  v.keys("Tab");
  await v.until("▌");
  v.keys("Down", "Space", "Down", "Enter");
  expect((await t.onlyFeedback()).value).toEqual(["Green"]);
});

test("Choice: selecting a second option in a single Choice replaces the first", async () => {
  const t = box.current;
  t.show({ source: `root = Choice("Which?", ["Red", "Green", "Blue"])` });
  const v = t.viewer();
  await v.until("Which?");
  v.keys("Tab");
  await v.until("▌");
  v.keys("Space", "Down", "Down", "Space", "Enter");
  expect((await t.onlyFeedback()).value).toEqual(["Blue"]);
});

test("Choice: Enter on the other option starts typing, and Enter sends the typed text", async () => {
  const t = box.current;
  const id = draw(t, { file: example("interactive") });
  const v = t.viewer();
  await v.until("Pick a database");
  await tabTo(v, "Where should the cache run?");
  v.keys("Down", "Down", "Enter");
  await caretShown(v);
  v.type("a sidecar");
  await v.until("a sidecar");
  v.keys("Enter");
  await v.until("✓ sent: a sidecar");
  expect(await t.onlyFeedback()).toEqual({
    docId: id,
    statementId: "cache",
    kind: "choice",
    value: ["a sidecar"],
    statement: 'cache = Choice("Where should the cache run?", ["same host", "own host"], null, "somewhere else")',
    title: "Pick a database",
    at: FEEDBACK_AT,
  });
});

test("multi Choice: space toggles each option and Enter sends all the picks", async () => {
  const t = box.current;
  const id = draw(t, { file: example("interactive") });
  const v = t.viewer();
  await v.until("Pick a database");
  await tabTo(v, "Also set up:");
  v.keys("Space", "Down", "Down", "Space", "Enter");
  const s = await v.until("sent: metrics, a runbook");
  expect(s).toContain("✓ sent: metrics, a runbook");
  expect(await t.onlyFeedback()).toEqual({
    docId: id,
    statementId: "extras",
    statement: 'extras = Choice("Also set up:", ["metrics", "alerts", "a runbook"], true)',
    kind: "choice",
    value: ["metrics", "a runbook"],
    title: "Pick a database",
    at: FEEDBACK_AT,
  });
});

test("multi Choice: a second space on an option takes it back out", async () => {
  const t = box.current;
  t.show({ source: `root = Choice("Also:", ["metrics", "alerts", "runbook"], true)` });
  const v = t.viewer();
  await v.until("Also:");
  v.keys("Tab");
  await v.until("▌");
  v.keys("Space", "Down", "Space", "Up", "Space", "Enter");
  expect((await t.onlyFeedback()).value).toEqual(["alerts"]);
});

test("arrows on a focused Choice move its cursor and do not scroll the doc", async () => {
  const t = box.current;
  const rows = Array.from({ length: 40 }, (_, i) => `filler ${i}`);
  t.show({ source: `root = Stack([pick, rest])\npick = Choice("Which?", ["Red", "Green", "Blue"])\nrest = List(${JSON.stringify(rows)})` });
  const v = t.viewer({ rows: 16 });
  await v.until("Which?");
  v.keys("Tab");
  await v.until("▌");
  const top = v.screen().split("\n")[1];
  v.keys("Down", "Down", "Enter");
  const s = await v.until("✓ sent: Blue");
  expect(s.split("\n")[1]!.replace("💬", "").trimEnd()).toBe(top!.replace("💬", "").trimEnd());
  expect((await t.onlyFeedback()).value).toEqual(["Blue"]);
});

test("the same arrows scroll when nothing is focused", async () => {
  const t = box.current;
  const rows = Array.from({ length: 40 }, (_, i) => `filler ${i}`);
  t.show({ source: `root = Stack([pick, rest])\npick = Choice("Which?", ["Red", "Green", "Blue"])\nrest = List(${JSON.stringify(rows)})` });
  const v = t.viewer({ rows: 16 });
  await v.until("Which?");
  v.keys("Down");
  await v.until((s) => !s.split("\n")[1]!.includes("Which?"));
});

test("Input: Enter on the focused field starts typing and Enter sends the answer", async () => {
  const t = box.current;
  const id = draw(t, { source: `root = Stack([note, ttl])\nnote = Text("note")\nttl = Input("What TTL?", "e.g. 24h")` });
  const v = t.viewer();
  await v.until("What TTL?");
  await tabTo(v, "What TTL?");
  v.keys("Enter");
  await caretShown(v);
  v.type("48h");
  await v.until("48h");
  v.keys("Enter");
  const s = await v.until("✓ sent: 48h");
  expect(s).not.toContain("e.g. 24h");
  expect(await t.onlyFeedback()).toEqual({
    docId: id,
    statementId: "ttl",
    statement: 'ttl = Input("What TTL?", "e.g. 24h")',
    kind: "input",
    text: "48h",
    at: FEEDBACK_AT,
  });
});

test("Input: until Enter starts typing, keys on the focused field are not text", async () => {
  const t = box.current;
  t.show({ source: `root = Stack([note, ttl])\nnote = Text("note")\nttl = Input("What TTL?", "e.g. 24h")` });
  const v = t.viewer();
  await v.until("What TTL?");
  await tabTo(v, "What TTL?");
  v.type("zzz");
  v.keys("Enter");
  await caretShown(v);
  v.type("typed");
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("typed");
});

test("Input: Enter on an answered field lets you send a new answer", async () => {
  const t = box.current;
  t.show({ source: `root = Stack([note, ttl])\nnote = Text("note")\nttl = Input("What TTL?", "e.g. 24h")` });
  const v = t.viewer();
  await v.until("What TTL?");
  await tabTo(v, "What TTL?");
  v.keys("Enter");
  await caretShown(v);
  v.type("48h");
  v.keys("Enter");
  await v.until("✓ sent: 48h");
  expect((await t.onlyFeedback()).text).toBe("48h");
  v.keys("Enter");
  await caretShown(v);
  v.keys("C-u");
  v.type("72h");
  v.keys("Enter");
  await v.until("✓ sent: 72h");
  expect((await t.onlyFeedback()).text).toBe("72h");
});
