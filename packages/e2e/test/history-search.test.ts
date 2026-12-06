import { expect, test } from "bun:test";
import { useSandbox, type Pane, type Sandbox } from "../src/harness.ts";

const box = useSandbox();

const header = (screen: string) => screen.split("\n")[0]!;
const position = (screen: string) => /(\d+\/\d+)/.exec(header(screen))?.[1];
const lineWith = (screen: string, text: string) => screen.split("\n").find((l) => l.includes(text));
const stripSgr = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const reversed = (v: Pane, text: string) =>
  /\x1b\[[0-9;]*\b7m/.test(
    v
      .styled()
      .split("\n")
      .find((l) => stripSgr(l).includes(text)) ?? "",
  );

async function threeDocs(t: Sandbox) {
  t.show({ source: `root = Text("doc AAA")` });
  t.show({ source: `root = Text("doc BBB")` }, { title: "Second one" });
  t.show({ source: `root = Text("doc CCC")` });
  const v = t.viewer();
  await v.until("doc CCC");
  return v;
}

test("h lists the docs newest first with the one on screen marked, and Enter jumps to an older doc", async () => {
  const v = await threeDocs(box.current);
  v.keys("h");
  const list = await v.until("Enter open");
  const rows = list
    .split("\n")
    .slice(1)
    .filter((l) => /\d\d:\d\d/.test(l));
  expect(rows.map((l) => l.replace(/.*\d\d:\d\d\s+/, "").trim())).toEqual(["doc CCC", "Second one", "doc AAA"]);
  expect(lineWith(list, "doc CCC")).toContain("●");
  expect(lineWith(list, "doc AAA")).not.toContain("●");
  v.keys("j", "j");
  v.keys("Enter");
  const s = await v.until((x) => x.includes("doc AAA") && !x.includes("Enter open"));
  expect(position(s)).toBe("1/3");
  expect(header(s)).toContain("history");
});

test("Esc and h close the list without moving", async () => {
  const v = await threeDocs(box.current);
  v.keys("h");
  await v.until("Enter open");
  v.keys("Escape");
  let s = await v.until((x) => !x.includes("Enter open"));
  expect(s).toContain("doc CCC");
  expect(position(s)).toBe("3/3");
  v.keys("h");
  await v.until("Enter open");
  v.keys("h");
  s = await v.until((x) => !x.includes("Enter open"));
  expect(s).toContain("doc CCC");
});

test("the [History] button opens the list and a click on a row opens that doc", async () => {
  const v = await threeDocs(box.current);
  v.click("[History]");
  await v.until("Enter open");
  v.click("Second one");
  const s = await v.until("doc BBB");
  expect(position(s)).toBe("2/3");
  expect(s).not.toContain("Enter open");
});

const ROWS = 12;
const ITEMS = 60;
const item = (n: number) => (n === 30 ? "alpha Needle here" : n === 55 ? "omega needle there" : `item-${String(n).padStart(2, "0")}`);
const LONG = `root = List(${JSON.stringify(Array.from({ length: ITEMS }, (_, i) => item(i + 1)))})`;

test("/ highlights every match as you type, scrolls to the first, n and N step, Enter keeps, Esc clears", async () => {
  const t = box.current;
  t.show({ source: LONG });
  const v = t.viewer({ rows: ROWS });
  await v.until("item-01");
  v.type("/needle");
  let s = await v.until("match 1/2");
  expect(s).toContain("alpha Needle here");
  expect(s).not.toContain("item-01");
  expect(reversed(v, "alpha Needle")).toBe(true);
  v.keys("Enter");
  s = await v.until("n next");
  expect(s).toContain("/needle");
  expect(reversed(v, "alpha Needle")).toBe(true);
  v.keys("n");
  s = await v.until("match 2/2");
  expect(s).toContain("omega needle there");
  expect(reversed(v, "omega needle")).toBe(true);
  v.keys("N");
  s = await v.until("match 1/2");
  expect(s).toContain("alpha Needle here");
  const top = s.split("\n")[1];
  v.keys("k");
  s = await v.until((x) => x.split("\n")[1] !== top);
  expect(reversed(v, "alpha Needle")).toBe(true);
  v.keys("Escape");
  s = await v.until((x) => !x.includes("n next"));
  expect(reversed(v, "alpha Needle")).toBe(false);
});

test("h, /, n and N type into an open comment box instead of opening anything", async () => {
  const t = box.current;
  t.show({ source: `root = Text("a line of text")` });
  const v = t.viewer();
  await v.until("a line of text");
  v.keys("c");
  await v.until("comment on root");
  v.type("h/nN");
  const s = await v.until("h/nN");
  expect(s).not.toContain("Enter open");
  expect(s).not.toContain("match");
  expect(s).toContain("comment on root");
});

test("in the list, [ and ] close it and step to the neighbouring doc, and a key with no meaning there does nothing", async () => {
  const v = await threeDocs(box.current);
  v.keys("h");
  await v.until("Enter open");
  v.keys("x", "[");
  let s = await v.until((x) => x.includes("doc BBB") && !x.includes("Enter open"));
  expect(position(s)).toBe("2/3");
  v.keys("h");
  await v.until("Enter open");
  v.keys("]");
  s = await v.until((x) => x.includes("doc CCC") && !x.includes("Enter open"));
  expect(position(s)).toBe("3/3");
});

test("a doc drawn while the list is open joins the list, which stays open", async () => {
  const t = box.current;
  const v = await threeDocs(t);
  v.keys("h");
  await v.until("Enter open");
  t.show({ source: `root = Text("doc DDD")` });
  const s = await v.until("doc DDD");
  expect(s).toContain("Enter open");
  expect(s).toContain("doc AAA");
  expect(s).toContain("Second one");
});

const TWO_NEEDLES = `root = Stack([first, second])
first = Text("first needle")
second = Text("second needle")`;

async function typingNeedle(t: Sandbox) {
  t.show({ source: TWO_NEEDLES });
  const v = t.viewer();
  await v.until("second needle");
  v.type("/needle");
  await v.until((s) => s.includes("/needle") && s.includes("match 1/2"));
  return v;
}

test("Esc while still typing a search drops the query and its highlights", async () => {
  const v = await typingNeedle(box.current);
  v.keys("Escape");
  const s = await v.until((x) => !x.includes("match 1/2"));
  expect(s).not.toContain("/needle");
  expect(reversed(v, "first needle")).toBe(false);
});

test("Tab while typing a search keeps the matches and starts walking the statements", async () => {
  const v = await typingNeedle(box.current);
  v.keys("Tab");
  const s = await v.until((x) => x.split("\n").some((l) => l.startsWith("▌") && l.includes("first needle")));
  expect(s).toContain("/needle");
  expect(reversed(v, "second needle")).toBe(true);
  v.keys("n");
  await v.until("match 2/2");
});

test("a click in the query moves the caret there, and a click on the doc ends the typing", async () => {
  const v = await typingNeedle(box.current);
  const query = v.locate("/needle");
  v.press({ x: query.x + 3, y: query.y });
  v.type("X");
  await v.until("/neXedle");
  v.keys("BSpace");
  await v.until("match 1/2");
  v.click("second needle");
  const s = await v.until((x) => x.split("\n").some((l) => l.startsWith("▌") && l.includes("second needle")));
  expect(s).toContain("/needle");
  v.type("n");
  await v.until("match 2/2");
});
