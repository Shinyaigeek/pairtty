import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useSandbox, type Sandbox } from "../src/harness.ts";

const box = useSandbox();

const header = (screen: string) => screen.split("\n")[0]!;
const footer = (screen: string) =>
  screen
    .split("\n")
    .filter((l) => l.trim())
    .at(-1)!;
const position = (screen: string) => /(\d+\/\d+)/.exec(header(screen))?.[1];
const docFile = (t: Sandbox, id: string) => join(t.home, "agent-a", "docs", `${id}.json`);

test("show --replace redraws the doc on screen in place, under the same id", async () => {
  const t = box.current;
  t.show({ source: `root = Text("first draft")` });
  const [id] = t.docIds();
  const v = t.viewer();
  await v.until("first draft");
  t.show({ source: `root = Text("second draft")` }, { replace: id });
  const s = await v.until("second draft");
  expect(s).not.toContain("first draft");
  expect(position(s)).toBe("1/1");
  expect(footer(s)).not.toContain("newer doc");
  expect(t.docIds()).toEqual([id!]);
});

const list = (word: string) =>
  `root = Stack([steps])\nsteps = List(${JSON.stringify(Array.from({ length: 60 }, (_, i) => `${word}-${String(i + 1).padStart(2, "0")}`))})`;
const firstItem = (screen: string) => Number(/(?:item|entry)-(\d+)/.exec(screen)?.[1]);

test("a replace keeps the scroll position and the focused statement", async () => {
  const t = box.current;
  t.show({ source: list("item") });
  const [id] = t.docIds();
  const v = t.viewer({ rows: 12 });
  await v.until("item-01");
  v.keys("Tab");
  await v.until((s) => footer(s).includes("steps"));
  v.keys("j", "j", "j");
  await v.until((s) => firstItem(s) === 4);
  t.show({ source: list("entry") }, { replace: id });
  const s = await v.until("entry-");
  expect(firstItem(s)).toBe(4);
  expect(footer(s)).toContain("steps");
});

async function onFirstOfThree(t: Sandbox) {
  for (const n of ["AAA", "BBB", "CCC"]) t.show({ source: `root = Text("doc ${n}")` });
  const v = t.viewer();
  await v.until("doc CCC");
  v.keys("[");
  await v.until("doc BBB");
  v.keys("[");
  const s = await v.until("doc AAA");
  expect(position(s)).toBe("1/3");
  expect(footer(s)).toMatch(/\b2 newer docs\b/);
  return v;
}

test("in history, a replaced newer doc is not a new doc, and the doc on screen redraws without leaving history", async () => {
  const t = box.current;
  const v = await onFirstOfThree(t);
  const [aaa, , ccc] = t.docIds();
  const r = t.show({ source: `root = Text("doc CCC again")` }, { replace: ccc });
  expect(r.out.trim()).toBe(`replaced ${ccc} in the open viewer (redrawn now if the user is on it, or when they go back to it)`);
  const m = await t.mcp().tool("render_ui", { source: `root = Text("doc CCC again")`, replace: ccc });
  expect(m.text).toContain("now if the user is on it, or when they go back to it");
  expect(m.text).not.toContain("It is showing");
  t.show({ source: `root = Text("doc AAA again")` }, { replace: aaa });
  const s = await v.until("doc AAA again");
  expect(position(s)).toBe("1/3");
  expect(header(s)).toContain("history");
  expect(footer(s)).toMatch(/\b2 newer docs\b/);
  v.keys("]", "]");
  await v.until("doc CCC again");
});

test("the second word of show's output is the id, with and without a viewer, and --replace takes it", async () => {
  const t = box.current;
  const stored = t.show({ source: `root = Text("v1")` });
  const id = stored.out.split(" ")[1]!;
  expect(stored.out).toStartWith(`stored ${id} and no viewer is open`);
  t.show({ source: `root = Text("v2")` }, { replace: id });
  const v = t.viewer();
  await v.until("v2");
  const shown = t.show({ source: `root = Text("v3")` });
  const id2 = shown.out.split(" ")[1]!;
  expect(shown.out.trim()).toBe(`shown ${id2} in the open viewer`);
  expect(t.show({ source: `root = Text("v4")` }, { replace: id2 }).out).toStartWith(`replaced ${id2} in the open viewer`);
  await v.until("v4");
  expect(t.docIds()).toEqual([id, id2]);
});

test("a replace of an older doc says the viewer redraws it now if the user is on it or when they go back, from the CLI and from render_ui", async () => {
  const t = box.current;
  t.show({ source: `root = Text("first")` });
  t.show({ source: `root = Text("second")` });
  const [first] = t.docIds();
  const v = t.viewer();
  await v.until("second");
  const r = t.show({ source: `root = Text("first again")` }, { replace: first });
  expect(r.out.trim()).toBe(`replaced ${first} in the open viewer as an older doc (redrawn now if the user is on it, or when they go back to it)`);
  const m = await t.mcp().tool("render_ui", { source: `root = Text("first once more")`, replace: first });
  expect(m.isError).toBe(false);
  expect(m.text).toContain("go back to it");
  expect(m.text).not.toContain("It is showing");
  v.keys("[");
  await v.until("first once more");
});

const QUESTION = (note: string) => `root = Stack([note, pick])
note = Text("${note}")
pick = Choice("Which store?", ["Redis", "Postgres"])`;

test("an answered Choice stays answered when the doc around it is replaced", async () => {
  const t = box.current;
  t.show({ source: QUESTION("step 1 of 2") });
  const [id] = t.docIds();
  const v = t.viewer();
  await v.until("Which store?");
  v.click("( ) Postgres");
  await v.until("(•) Postgres");
  v.click("[Send]", { below: "Which store?" });
  await v.until("sent: Postgres");
  expect(await t.onlyFeedback()).toMatchObject({ docId: id, statementId: "pick", value: ["Postgres"] });
  t.show({ source: QUESTION("step 2 of 2") }, { replace: id });
  const s = await v.until("step 2 of 2");
  expect(s).toContain("✓ sent: Postgres");
  v.keys("a");
  await v.until("ask the agent");
  v.type("why");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toMatchObject({ docId: id, kind: "ask", text: "why" });
});

test("an answered Choice replaced by an Input under the same id keeps the viewer alive and shows the field", async () => {
  const t = box.current;
  t.show({ source: QUESTION("step 1 of 2") });
  const [id] = t.docIds();
  const v = t.viewer();
  await v.until("Which store?");
  v.click("( ) Postgres");
  await v.until("(•) Postgres");
  v.click("[Send]", { below: "Which store?" });
  await v.until("sent: Postgres");
  t.show({ source: `root = Stack([note, pick])\nnote = Text("step 2 of 2")\npick = Input("Which store?", "type one")` }, { replace: id });
  const s = await v.until("type one");
  expect(s).not.toContain("sent: Postgres");
  expect(s).not.toContain("VIEWER-EXITED");
});

test("--replace with an unknown id or no id fails and stores nothing", () => {
  const t = box.current;
  const unknown = t.cli(["show", "--replace", "nope-123", "-"], { stdin: `root = Text("x")` });
  expect(unknown.code).toBe(1);
  expect(unknown.err).toContain("nope-123");
  const bare = t.cli(["show", "-", "--replace"], { stdin: `root = Text("x")` });
  expect(bare.code).toBe(1);
  expect(bare.err).toContain("--replace");
  expect(t.docIds()).toEqual([]);
});

test("--replace and render_ui reject an empty id and an id longer than any doc id, and store nothing", async () => {
  const t = box.current;
  const empty = t.cli(["show", "--replace", "", "-"], { stdin: `root = Text("x")` });
  expect([empty.code, empty.err.trim()]).toEqual([1, "pairtty: the doc id is empty"]);
  const long = t.cli(["show", "--replace", "x".repeat(300), "-"], { stdin: `root = Text("x")` });
  expect([long.code, long.err.trim()]).toEqual([1, "pairtty: the doc id is 300 characters long; doc ids are at most 64"]);
  const m = t.mcp();
  const blank = await m.tool("render_ui", { source: `root = Text("x")`, replace: "" });
  expect([blank.isError, blank.text]).toEqual([true, expect.stringContaining("the doc id is empty")]);
  const nul = await m.tool("render_ui", { source: `root = Text("x")`, replace: null });
  expect([nul.isError, nul.text]).toEqual([true, expect.stringContaining("render_ui argument `replace` must be a string, not null")]);
  expect(t.docIds()).toEqual([]);
});

test("--replace with a path instead of an id stays inside the session, from the CLI and from render_ui", async () => {
  const t = box.current;
  t.show({ source: `root = Text("theirs")` }, { session: "agent-b" });
  const [theirs] = t.docIds("agent-b");
  const file = join(t.home, "agent-b", "docs", `${theirs}.json`);
  const before = readFileSync(file);
  const path = `../../agent-b/docs/${theirs}`;
  const r = t.cli(["show", "--replace", path, "-"], { stdin: `root = Text("mine")` });
  expect(r.code).toBe(1);
  expect(r.err).toContain(path);
  const m = await t.mcp().tool("render_ui", { source: `root = Text("mine")`, replace: path });
  expect(m.isError).toBe(true);
  expect(readFileSync(file)).toEqual(before);
  expect(t.docIds()).toEqual([]);
  expect(t.docIds("agent-b")).toEqual([theirs!]);
});

test("--replace with an invalid program leaves the stored doc and the viewer as they were", async () => {
  const t = box.current;
  t.show({ source: `root = Text("still here")` });
  const [id] = t.docIds();
  const before = readFileSync(docFile(t, id!));
  const r = t.cli(["show", "--replace", id!, "-"], { stdin: `root = Txet("broken")` });
  expect(r.code).toBe(1);
  expect(readFileSync(docFile(t, id!))).toEqual(before);
  await t.viewer().until("still here");
});

test("MCP: render_ui offers replace, and a replace redraws the doc under its id", async () => {
  const t = box.current;
  const m = t.mcp();
  const list = await m.request("tools/list");
  const render = list.result.tools.find((x: any) => x.name === "render_ui");
  expect(render.inputSchema.properties.replace.type).toBe("string");
  const first = await m.tool("render_ui", { source: `root = Text("progress 10%")` });
  const id = /Rendered doc (\S+)\./.exec(first.text)![1]!;
  const second = await m.tool("render_ui", { source: `root = Text("progress 90%")`, replace: id });
  expect(second.isError).toBe(false);
  expect(second.text).toStartWith(`Replaced doc ${id}.`);
  expect(t.docIds()).toEqual([id]);
  await t.viewer().until("progress 90%");
  const unknown = await m.tool("render_ui", { source: `root = Text("x")`, replace: "nope-123" });
  expect(unknown.isError).toBe(true);
  expect(unknown.text).toContain("nope-123");
  expect(t.docIds()).toEqual([id]);
  expect((await m.tool("render_ui", { source: `root = Text("fresh")` })).text).toStartWith("Rendered doc");
  expect(t.docIds()).toHaveLength(2);
});
