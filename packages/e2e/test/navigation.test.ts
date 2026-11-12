import { expect, test } from "bun:test";
import { example, useSandbox, type Pane, type Sandbox } from "../src/harness.ts";

const box = useSandbox();

const ROWS = 12;
const ITEMS = 60;
const name = (n: number) => `item-${String(n).padStart(2, "0")}`;
const LONG = `root = List(${JSON.stringify(Array.from({ length: ITEMS }, (_, i) => name(i + 1)))})`;

const items = (screen: string) => [...screen.matchAll(/item-(\d+)/g)].map((m) => Number(m[1]));
const first = (screen: string) => items(screen)[0];
const last = (screen: string) => items(screen).at(-1);

const header = (screen: string) => screen.split("\n")[0]!;
const footer = (screen: string) =>
  screen
    .split("\n")
    .filter((l) => l.trim())
    .at(-1)!;
const position = (screen: string) => /(\d+\/\d+)/.exec(header(screen))?.[1];
const inHistory = (screen: string) => header(screen).includes("history");

async function longDoc(t: Sandbox) {
  t.show({ source: LONG });
  const v = t.viewer({ rows: ROWS });
  await v.until((s) => first(s) === 1);
  return v;
}

async function toBottom(v: Pane) {
  v.keys("G");
  return first(await v.until((s) => last(s) === ITEMS))!;
}

async function threeDocs(t: Sandbox) {
  for (const n of ["AAA", "BBB", "CCC"]) t.show({ source: `root = Text("doc ${n}")` });
  const v = t.viewer();
  await v.until("doc CCC");
  return v;
}

for (const [down, up] of [
  ["j", "k"],
  ["Down", "Up"],
]) {
  test(`${down} scrolls down one line and ${up} scrolls up one line`, async () => {
    const v = await longDoc(box.current);
    v.keys(down!);
    await v.until((s) => first(s) === 2);
    v.keys(down!);
    await v.until((s) => first(s) === 3);
    v.keys(up!);
    await v.until((s) => first(s) === 2);
    v.keys(up!);
    await v.until((s) => first(s) === 1);
  });
}

for (const [down, up] of [
  ["NPage", "PPage"],
  ["Space", "b"],
]) {
  test(`${down} moves one page down without skipping a line, and ${up} moves one page back`, async () => {
    const v = await longDoc(box.current);
    const start = items(v.screen());
    const page = start.length;
    v.keys(down!);
    const s = await v.until((x) => first(x)! > 1);
    const moved = first(s)! - 1;
    expect(moved).toBeGreaterThan(page / 2);
    expect(moved).toBeLessThanOrEqual(page);
    v.keys(down!);
    await v.until((x) => first(x) === 1 + 2 * moved);
    v.keys(up!);
    await v.until((x) => first(x) === 1 + moved);
    v.keys(up!);
    await v.until((x) => first(x) === 1);
  });
}

for (const [bottom, top] of [
  ["G", "g"],
  ["End", "Home"],
]) {
  test(`${bottom} jumps to the bottom and ${top} jumps to the top`, async () => {
    const v = await longDoc(box.current);
    v.keys(bottom!);
    const s = await v.until((x) => last(x) === ITEMS);
    expect(items(s)).not.toContain(1);
    v.keys(top!);
    const t = await v.until((x) => first(x) === 1);
    expect(items(t)).not.toContain(ITEMS);
  });
}

test("no scroll key goes past the top: the next line down is still one press away", async () => {
  const v = await longDoc(box.current);
  v.keys("k", "Up", "PPage", "b", "g", "Home");
  v.keys("j");
  await v.until((s) => first(s) === 2);
});

test("no scroll key goes past the bottom: the last item stays on screen and one line up is one press away", async () => {
  const v = await longDoc(box.current);
  const top = await toBottom(v);
  v.keys("j", "Down", "NPage", "Space", "G", "End");
  v.keys("k");
  const s = await v.until((x) => first(x) === top - 1);
  expect(last(s)).toBe(ITEMS - 1);
  v.keys("j");
  await v.until((x) => last(x) === ITEMS);
});

test("a doc that fits the pane does not scroll at all", async () => {
  const t = box.current;
  t.show({ source: `root = Stack([a, b])\na = Text("first line")\nb = Text("second line")` });
  const v = t.viewer({ rows: ROWS });
  expect((await v.until("second line")).split("\n")[1]).toContain("first line");
  v.keys("j", "NPage", "Space", "G", "End");
  v.keys("Tab");
  expect((await v.until("▌")).split("\n")[1]).toContain("first line");
});

test("a real example scrolls by line and by page and comes back", async () => {
  const t = box.current;
  t.show({ file: example("structured") });
  const v = t.viewer();
  const contentLine = (s: string) => s.split("\n")[1];
  const top = contentLine(await v.until("Latency by service"));
  v.keys("j", "j", "j");
  await v.until((s) => contentLine(s) !== top);
  v.keys("k", "k", "k");
  await v.until((s) => contentLine(s) === top);
  v.keys("NPage");
  await v.until((s) => !s.includes("Latency by service"));
  v.keys("PPage");
  await v.until("Latency by service");
});

test("the newest doc shows its position and no history marker", async () => {
  const v = await threeDocs(box.current);
  const s = v.screen();
  expect(position(s)).toBe("3/3");
  expect(inHistory(s)).toBe(false);
});

test("[ walks back with the history marker and ] walks forward, dropping it at the newest", async () => {
  const v = await threeDocs(box.current);
  v.keys("[");
  let s = await v.until("doc BBB");
  expect(position(s)).toBe("2/3");
  expect(inHistory(s)).toBe(true);
  v.keys("[");
  s = await v.until("doc AAA");
  expect(position(s)).toBe("1/3");
  expect(inHistory(s)).toBe(true);
  v.keys("]");
  s = await v.until("doc BBB");
  expect(position(s)).toBe("2/3");
  expect(inHistory(s)).toBe(true);
  v.keys("]");
  s = await v.until("doc CCC");
  expect(position(s)).toBe("3/3");
  expect(inHistory(s)).toBe(false);
});

test("[ at the oldest doc stays there: the next ] lands on the second doc", async () => {
  const v = await threeDocs(box.current);
  v.keys("[", "[");
  await v.until("doc AAA");
  v.keys("[", "[");
  v.keys("]");
  const s = await v.until("doc BBB");
  expect(position(s)).toBe("2/3");
});

test("] at the newest doc stays there: the next [ lands on the doc before it", async () => {
  const v = await threeDocs(box.current);
  v.keys("]", "]");
  v.keys("[");
  const s = await v.until("doc BBB");
  expect(position(s)).toBe("2/3");
});

test("with a single doc [ and ] change nothing", async () => {
  const t = box.current;
  t.show({ source: `root = Text("the only doc")` });
  const v = t.viewer();
  await v.until("the only doc");
  v.keys("[", "]", "[");
  v.keys("Tab");
  const s = await v.until("▌");
  expect(s).toContain("the only doc");
  expect(position(s)).toBe("1/1");
  expect(inHistory(s)).toBe(false);
});

test("a new doc while in history shows a notice with the count and does not jump", async () => {
  const t = box.current;
  const v = await threeDocs(t);
  v.keys("[", "[");
  await v.until("doc AAA");
  t.show({ source: `root = Text("doc DDD")` });
  let s = await v.until((x) => /\b3 newer docs?\b/.test(footer(x)));
  expect(footer(s)).toContain("]");
  expect(s).toContain("doc AAA");
  expect(s).not.toContain("doc DDD");
  expect(position(s)).toBe("1/4");
  expect(inHistory(s)).toBe(true);

  t.show({ source: `root = Text("doc EEE")` });
  s = await v.until((x) => /\b4 newer docs?\b/.test(footer(x)));
  expect(s).toContain("doc AAA");
  expect(position(s)).toBe("1/5");
});

test("the footer keeps saying how many docs are newer while you scroll an older doc", async () => {
  const t = box.current;
  t.show({ source: LONG });
  t.show({ source: `root = Text("second doc")` });
  const v = t.viewer({ rows: ROWS });
  await v.until("second doc");
  v.keys("[");
  await v.until((s) => first(s) === 1);
  t.show({ source: `root = Text("third doc")` });
  await v.until((s) => /\b2 newer docs?\b/.test(footer(s)));
  v.keys("j");
  const s = await v.until((x) => first(x) === 2);
  expect(footer(s)).toMatch(/\b2 newer docs?\b/);
});

test("the newest doc follows new docs again after coming back from history", async () => {
  const t = box.current;
  const v = await threeDocs(t);
  v.keys("[");
  await v.until("doc BBB");
  v.keys("]");
  await v.until("doc CCC");
  t.show({ source: `root = Text("doc DDD")` });
  const s = await v.until("doc DDD");
  expect(position(s)).toBe("4/4");
  expect(inHistory(s)).toBe(false);
});

test("history across real examples: back, notice on a new doc, forward to the newest", async () => {
  const t = box.current;
  t.show({ file: example("interactive") });
  t.show({ file: example("layout") });
  const v = t.viewer();
  await v.until("Weekly status");
  v.keys("[");
  let s = await v.until("Pick a database");
  expect(inHistory(s)).toBe(true);
  expect(position(s)).toBe("1/2");
  t.show({ file: example("charts") });
  s = await v.until("newer doc");
  expect(s).toContain("Pick a database");
  expect(footer(s)).toContain("press ] to view");
  v.keys("]");
  await v.until("Weekly status");
  v.keys("]");
  s = await v.until("Sessions per day");
  expect(position(s)).toBe("3/3");
});
