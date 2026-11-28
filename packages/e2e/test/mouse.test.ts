import { expect, test } from "bun:test";
import { example, useSandbox, type Cell, type Pane } from "../src/harness.ts";

const box = useSandbox();

const COLS = 100;

const lines = (screen: string) => screen.split("\n");
const rowOf = (screen: string, text: string) => lines(screen).findIndex((l) => l.includes(text));
const markers = (screen: string) => lines(screen).flatMap((l, y) => (l.includes("💬") ? [y] : []));
const focusedRows = (screen: string) => lines(screen).flatMap((l, y) => (l.startsWith("▌") ? [y] : []));

function pressButton(v: Pane, button: 1 | 2, p: Cell) {
  v.type(`\x1b[<${button};${p.x};${p.y}M`);
  v.type(`\x1b[<${button};${p.x};${p.y}m`);
}

async function open(source: string, landmark: string) {
  const t = box.current;
  t.show({ source });
  const v = t.viewer({ cols: COLS, rows: 30 });
  await v.until(landmark);
  return { t, v };
}

async function commentOn(v: Pane, text: string) {
  v.hover(v.locate(text));
  await v.until("💬");
  v.click("💬");
  await v.until("[Cancel]");
}

const THREE = `root = Stack([above, target, below])
above = Text("Above words")
target = Text("Target words")
below = Text("Below words")`;

const NO_FIELD = `root = Stack([plain, many])
plain = Text("Plain words")
many = Choice("Also set up:", ["metrics", "alerts", "runbook"], true)`;

const ROWS = Array.from({ length: 60 }, (_, i) => `row ${String(i + 1).padStart(2, "0")}`);
const LONG = `root = List(${JSON.stringify(ROWS)})`;

const PICKS = `title = "Pick check"
root = Stack([plain, pick, many, ttl])
plain = Text("Plain words")
pick = Choice("Which store?", ["Redis", "Postgres"])
many = Choice("Also set up:", ["metrics", "alerts", "runbook"], true)
ttl = Input("Ｗｈｉｃｈ TTL?", "e.g. 24h")`;

test("one wheel notch scrolls three lines down, and one notch up brings them back", async () => {
  const { v } = await open(LONG, "row 01");
  const top = rowOf(v.screen(), "row 10");
  v.wheel("down");
  await v.until((s) => rowOf(s, "row 10") === top - 3);
  v.wheel("down");
  await v.until((s) => rowOf(s, "row 10") === top - 6);
  v.wheel("up");
  await v.until((s) => rowOf(s, "row 10") === top - 3);
  v.wheel("up");
  await v.until((s) => rowOf(s, "row 10") === top);
});

test("clicking a block focuses the innermost block under the pointer", async () => {
  const { t, v } = await open(
    `root = Stack([intro, card])
intro = Text("Intro words")
card = Card([inner], "Card title")
inner = Text("Inner words")`,
    "Inner words",
  );
  v.click("Inner words");
  let s = await v.until((x) => focusedRows(x).includes(rowOf(x, "Inner words")));
  expect(focusedRows(s)).not.toContain(rowOf(s, "Card title"));
  expect(focusedRows(s)).not.toContain(rowOf(s, "Intro words"));
  v.keys("c");
  await v.until("[Cancel]");
  v.type("on inner");
  v.keys("Enter");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "inner", text: "on inner" }]);

  v.click("Card title");
  s = await v.until((x) => focusedRows(x).includes(rowOf(x, "Card title")));
  expect(focusedRows(s)).toContain(rowOf(s, "Inner words"));
  v.keys("c");
  await v.until("[Cancel]");
  v.type("on card");
  v.keys("Enter");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "card", text: "on card" }]);
});

test("hovering a block shows 💬 at the right edge of its first row, and only there", async () => {
  const { v } = await open(
    `root = Stack([note, items])
note = Text("ＣＬＩＣＫＴＯＣＯＭＭＥＮＴ")
items = List(["alpha", "beta", "gamma"])`,
    "gamma",
  );
  v.hover(v.locate("ＣＬＩＣＫ"));
  let s = await v.until("💬");
  expect(markers(s)).toEqual([rowOf(s, "ＣＬＩＣＫ")]);
  const marker = v.locate("💬");
  expect(marker.x).toBeGreaterThanOrEqual(COLS - 4);
  expect(marker.x + 1).toBeLessThanOrEqual(COLS);

  v.hover(v.locate("gamma"));
  s = await v.until((x) => markers(x).includes(rowOf(x, "alpha")));
  expect(markers(s)).toEqual([rowOf(s, "alpha")]);
  expect(v.locate("💬").x).toBe(marker.x);
});

test("the focused block keeps its 💬 after the pointer leaves, next to the hovered block's", async () => {
  const { v } = await open(THREE, "Target words");
  v.click("Target words");
  await v.until((s) => markers(s).includes(rowOf(s, "Target words")));
  v.hover(v.locate("Below words"));
  let s = await v.until((x) => markers(x).length === 2);
  expect(markers(s)).toEqual([rowOf(s, "Target words"), rowOf(s, "Below words")]);
  v.hover({ x: 1, y: 1 });
  s = await v.until((x) => markers(x).length === 1);
  expect(markers(s)).toEqual([rowOf(s, "Target words")]);
});

test("clicking a hovered block's 💬 opens a comment box under the block, and Send sends it", async () => {
  const { t, v } = await open(THREE, "Target words");
  await commentOn(v, "Target words");
  const s = v.screen();
  const buttons = rowOf(s, "[Send]");
  expect(lines(s)[buttons]).toMatch(/\[Send\] \[Cancel\]/);
  expect(buttons).toBeGreaterThan(rowOf(s, "Target words"));
  expect(buttons).toBeLessThan(rowOf(s, "Below words"));
  v.type("ＦＩＸＴＨＩＳ");
  await v.until("ＦＩＸＴＨＩＳ");
  expect(v.modes().cursor).toBe(true);
  v.click("[Send]");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "target", text: "ＦＩＸＴＨＩＳ" }]);
  await v.until((x) => !x.includes("[Cancel]"));
});

test("the focused block's 💬 opens a comment box on that block after the pointer has moved away", async () => {
  const { t, v } = await open(THREE, "Target words");
  v.click("Target words");
  await v.until("💬");
  v.hover({ x: 1, y: 1 });
  await v.until((s) => markers(s).length === 1);
  v.click("💬");
  await v.until("[Cancel]");
  v.type("focused");
  v.keys("Enter");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "target", text: "focused" }]);
});

test("a comment on a Text inside a Card opens under the whole Card", async () => {
  const { v } = await open(
    `root = Stack([card, after])
card = Card([inner, more], "Card title")
inner = Text("Inner words")
more = Text("More words")
after = Text("After words")`,
    "After words",
  );
  await commentOn(v, "Inner words");
  const s = v.screen();
  expect(rowOf(s, "[Send]")).toBeGreaterThan(rowOf(s, "More words") + 1);
  expect(rowOf(s, "[Send]")).toBeLessThan(rowOf(s, "After words"));
});

test("Cancel closes the box, throws its text away and sends nothing", async () => {
  const { t, v } = await open(THREE, "Target words");
  await commentOn(v, "Target words");
  v.type("discard me");
  await v.until("discard me");
  v.click("[Cancel]");
  const s = await v.until((x) => !x.includes("[Cancel]"));
  expect(s).not.toContain("discard me");

  await commentOn(v, "Target words");
  expect(v.screen()).not.toContain("discard me");
  v.type("keep me");
  v.click("[Send]");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "target", text: "keep me" }]);
});

test("a click inside the text moves the caret there, counting wide characters as two cells", async () => {
  const { t, v } = await open(THREE, "Target words");
  await commentOn(v, "Target words");
  v.type("ＯＮＥＴＷＯ");
  await v.until("ＯＮＥＴＷＯ");
  const typed = v.locate("ＯＮＥＴＷＯ");
  await v.until(() => v.caret().x === typed.x - 1 + 12);
  v.press({ x: typed.x + 6, y: typed.y });
  await v.until(() => v.caret().x === typed.x - 1 + 6 && v.caret().y === typed.y - 1);
  v.type("!");
  await v.until("ＯＮＥ!ＴＷＯ");
  v.click("[Send]");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "target", text: "ＯＮＥ!ＴＷＯ" }]);
});

test("clicking a single Choice option only picks it, and Send sends the last pick", async () => {
  const { t, v } = await open(PICKS, "Which store?");
  v.click("( ) Redis");
  await v.until("(•) Redis");
  v.click("( ) Postgres");
  expect(await v.until("(•) Postgres")).toContain("( ) Redis");
  expect(t.feedback()).toEqual([]);
  v.click("[Send]", { below: "Which store?" });
  await v.until("✓ sent: Postgres");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "choice", statementId: "pick", value: ["Postgres"] }]);
});

test("clicks toggle a multi Choice, and Send sends what stayed on", async () => {
  const { t, v } = await open(PICKS, "Also set up:");
  v.click("[ ] metrics");
  await v.until("[x] metrics");
  v.click("[ ] runbook");
  await v.until("[x] runbook");
  v.click("[ ] alerts");
  await v.until("[x] alerts");
  v.click("[x] alerts");
  await v.until("[ ] alerts");
  expect(t.feedback()).toEqual([]);
  v.click("[Send]", { below: "Also set up:" });
  await v.until("✓ sent: metrics, runbook");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "choice", statementId: "many", value: ["metrics", "runbook"] }]);
});

test("clicking a Choice's other option opens a field, and the typed text is sent as the answer", async () => {
  const { t, v } = await open(
    `root = Stack([plain, pick, many])\nplain = Text("Plain words")\npick = Choice("Which store?", ["Redis", "Postgres"], null, "something else")\nmany = Choice("Also set up:", ["metrics", "alerts"], true, "more")`,
    "Which store?",
  );
  v.click("( ) something else");
  await v.until(() => v.modes().cursor);
  v.type("Valkey ＯＫ");
  await v.until("Valkey ＯＫ");
  expect(t.feedback()).toEqual([]);
  v.click("[Send]", { below: "Which store?" });
  const s = await v.until("✓ sent: Valkey ＯＫ");
  expect(s).toContain("(•) Valkey ＯＫ");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "choice", statementId: "pick", value: ["Valkey ＯＫ"] }]);

  v.click("[ ] alerts");
  await v.until("[x] alerts");
  v.click("[ ] more");
  await v.until("[Cancel]");
  v.type("tracing");
  await v.until("tracing");
  v.keys("Enter");
  await v.until("✓ sent: alerts, tracing");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "choice", statementId: "many", value: ["alerts", "tracing"] }]);
});

test("clicking an Input field takes a paste, and Enter sends it on one line", async () => {
  const { t, v } = await open(PICKS, "e.g. 24h");
  v.click("e.g. 24h");
  await v.until(() => v.modes().cursor);
  v.paste("ＴＷＯ\nＤＡＹＳ");
  await v.until("ＴＷＯ ＤＡＹＳ");
  v.keys("Enter");
  const s = await v.until("✓ sent: ＴＷＯ ＤＡＹＳ");
  expect(s).not.toContain("e.g. 24h");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "input", statementId: "ttl", text: "ＴＷＯ ＤＡＹＳ" }]);
});

test("clicking the ✓ sent line of an Input reopens the answer to change and resend", async () => {
  const { t, v } = await open(PICKS, "e.g. 24h");
  v.click("e.g. 24h");
  await v.until(() => v.modes().cursor);
  v.type("48h");
  await v.until("48h");
  v.keys("Enter");
  await v.until("✓ sent: 48h");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "input", statementId: "ttl", text: "48h" }]);

  v.click("✓ sent: 48h");
  await v.until("[Cancel]");
  v.type(" or so");
  await v.until("48h or so");
  v.click("[Send]", { below: "Ｗｈｉｃｈ TTL?" });
  await v.until("✓ sent: 48h or so");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "input", statementId: "ttl", text: "48h or so" }]);
});

test("footer Prev goes back to the previous doc, and Next forward again", async () => {
  const t = box.current;
  t.show({ file: example("interactive") });
  t.show({ source: THREE });
  const v = t.viewer({ cols: COLS, rows: 30 });
  await v.until("Target words");
  v.click("[Prev]");
  const s = await v.until("Pick a database");
  expect(s).toContain("history");
  expect(s).not.toContain("Target words");
  v.click("[Next]");
  expect(await v.until("Target words")).not.toContain("Pick a database");
});

test("footer Ask opens a box whose Send asks the agent", async () => {
  const { t, v } = await open(THREE, "Target words");
  v.click("[Ask]");
  await v.until("[Cancel]");
  v.type("ＷＨＹ?");
  await v.until("ＷＨＹ?");
  v.click("[Send]");
  const [ask, ...rest] = await t.pollFeedback();
  expect(rest).toEqual([]);
  expect(ask.kind).toBe("ask");
  expect(ask.text).toBe("ＷＨＹ?");
  expect(ask.statementId).toBeUndefined();
});

test("footer Unfocus clears the focus, so a comment then goes on the whole doc", async () => {
  const { t, v } = await open(THREE, "Target words");
  v.click("Target words");
  await v.until((s) => focusedRows(s).includes(rowOf(s, "Target words")));
  v.click("[Unfocus]");
  await v.until((s) => focusedRows(s).length === 0);
  v.keys("c");
  await v.until("[Cancel]");
  v.type("whole doc");
  v.keys("Enter");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "root", text: "whole doc" }]);
});

test("clicking elsewhere leaves a comment box open with its text, and it can still be sent", async () => {
  const { t, v } = await open(THREE, "Target words");
  await commentOn(v, "Target words");
  v.type("half done");
  await v.until("half done");
  v.click("Below words");
  const s = await v.until((x) => focusedRows(x).includes(rowOf(x, "Below words")));
  expect(s).toContain("half done");
  expect(s).toContain("[Cancel]");
  expect(t.feedback()).toEqual([]);

  const text = v.locate("half done");
  v.press({ x: text.x + 9, y: text.y });
  await v.until(() => v.modes().cursor);
  v.type(" now");
  await v.until("half done now");
  v.click("[Send]");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "target", text: "half done now" }]);
});

test("clicking elsewhere leaves an Input field open with its text", async () => {
  const { t, v } = await open(PICKS, "e.g. 24h");
  v.click("e.g. 24h");
  await v.until(() => v.modes().cursor);
  v.type("a week");
  await v.until("a week");
  v.click("Plain words");
  const s = await v.until((x) => focusedRows(x).includes(rowOf(x, "Plain words")));
  expect(s).toContain("a week");
  expect(t.feedback()).toEqual([]);
  v.click("[Send]", { below: "Ｗｈｉｃｈ TTL?" });
  await v.until("✓ sent: a week");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "input", statementId: "ttl", text: "a week" }]);
});

for (const [name, button] of [
  ["middle", 1],
  ["right", 2],
] as const) {
  test(`${name} clicks do not pick, focus, open, or leave the doc`, async () => {
    const t = box.current;
    t.show({ file: example("layout") });
    t.show({ source: NO_FIELD });
    const v = t.viewer({ cols: COLS, rows: 30 });
    await v.until("Plain words");
    pressButton(v, button, v.locate("[ ] metrics"));
    pressButton(v, button, v.locate("[Send]", { below: "Also set up:" }));
    pressButton(v, button, v.locate("Plain words"));
    pressButton(v, button, v.locate("[Prev]"));
    pressButton(v, button, v.locate("[Ask]"));
    v.hover(v.locate("Plain words"));
    pressButton(v, button, (await v.until("💬"), v.locate("💬")));

    v.click("[ ] runbook");
    const s = await v.until("[x] runbook");
    expect(s).toContain("[ ] metrics");
    expect(s).toContain("Plain words");
    expect(s).not.toContain("history");
    expect(s).not.toContain("[Cancel]");
    expect(focusedRows(s)).not.toContain(rowOf(s, "Plain words"));
    expect(t.feedback()).toEqual([]);

    v.click("[Send]", { below: "Also set up:" });
    expect(await t.pollFeedback()).toMatchObject([{ kind: "choice", statementId: "many", value: ["runbook"] }]);
  });

  test(`${name} clicks on a box's buttons neither send nor discard it`, async () => {
    const { t, v } = await open(THREE, "Target words");
    await commentOn(v, "Target words");
    v.type("still here");
    await v.until("still here");
    pressButton(v, button, v.locate("[Send]"));
    pressButton(v, button, v.locate("[Cancel]"));
    v.type("!");
    await v.until("still here!");
    expect(t.feedback()).toEqual([]);
    v.click("[Send]");
    expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "target", text: "still here!" }]);
  });
}
