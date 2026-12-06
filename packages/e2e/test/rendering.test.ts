import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { PAIRTTY, example, ROOT, useSandbox, type Pane, type Sandbox, type Viewer } from "../src/harness.ts";

const box = useSandbox();

const PLACEHOLDER = "\u{10EEEE}";
const PNG = join(ROOT, "examples/assets/pairtty.png");
const PNG_SIZE = (() => {
  const header = readFileSync(PNG);
  return `${header.readUInt32BE(16)}×${header.readUInt32BE(20)}`;
})();

const EXAMPLES = {
  charts: ["Sessions per day", "ｔｅｓｔｓ"],
  code: ["src/render.ts", "renameSync(tmp"],
  diagram: ["Request path", "feedback.jsonl"],
  interactive: ["I need a store", "e.g. 24h"],
  layout: ["Weekly status", "Next review"],
  markdown: ["Release notes", "ｎｉｇｈｔｌｙ"],
  media: ["Inside a terminal", "brush stroke"],
  structured: ["Latency by service", "not installed"],
} as const;
const WIDTHS = [40, 80, 160];
const NAMES = Object.keys(EXAMPLES) as (keyof typeof EXAMPLES)[];

const lines = (screen: string) => screen.split("\n");
const widest = (screen: string) => Math.max(...lines(screen).map((l) => Bun.stringWidth(l)));

async function pages(v: Pane, bottom: string): Promise<string[]> {
  const seen = [v.screen()];
  for (;;) {
    v.keys("NPage");
    const last = seen.at(-1)!;
    const atBottom = seen.some((s) => s.includes(bottom));
    const next = await v.until((s) => s !== last, atBottom ? 300 : 3000).catch(() => null);
    if (next === null) {
      if (!atBottom) throw new Error(`paged to the end without seeing "${bottom}"\n${last}`);
      return seen;
    }
    seen.push(next);
  }
}

// tmux wraps whatever passes its right edge, so a pane as wide as tmux draws it could never show an overflow.
const TMUX_COLS = 200;
function paneNarrowerThanTmux(t: Sandbox, cols: number, rows = 24): Pane {
  return t.pane(`stty cols ${cols} rows ${rows}; ${PAIRTTY.join(" ")} view`, TMUX_COLS, rows);
}

for (const name of NAMES) {
  const [top, bottom] = EXAMPLES[name];
  for (const cols of WIDTHS) {
    test(`${name} at ${cols} columns shows its text from top to bottom within the pane`, async () => {
      const t = box.current;
      t.show({ file: example(name) });
      const v = t.viewer({ cols, rows: 24 });
      const s = await v.until(top);
      expect(lines(s)[0]).toContain("pairtty");
      for (const screen of await pages(v, bottom)) {
        expect(widest(screen)).toBeLessThanOrEqual(cols);
        expect(lines(screen)[23]).toMatch(cols < 43 ? /^ \[<\] \[>\] \[Hist\] / : /^ \[Prev\] \[Next\] \[History\] /);
      }
    });

    test(`${name} told it has ${cols} columns draws nothing past them`, async () => {
      const t = box.current;
      t.show({ file: example(name) });
      const v = paneNarrowerThanTmux(t, cols);
      await v.until(top);
      for (const screen of await pages(v, bottom)) expect(widest(screen)).toBeLessThanOrEqual(cols);
    });
  }
}

test("the overflow probe sees a line drawn past the width the program was told", async () => {
  const t = box.current;
  const p = t.pane(`stty cols 40; printf '%050d\\n' 0; cat`, TMUX_COLS, 5);
  expect(widest(await p.until("00000"))).toBe(50);
});

test("a Markdown statement draws its heading, bullets and numbered items in the viewer", async () => {
  const t = box.current;
  t.show({ source: `root = Markdown("# Deploy checklist\\n\\n- build the image\\n\\n1. roll out canary")` });
  const v = t.viewer();
  const s = await v.until("Deploy checklist");
  expect(s).toContain("• build the image");
  expect(s).toContain("1. roll out canary");
});

test("a Flow with a self-loop on a node that two paths pass through draws in the viewer", async () => {
  const t = box.current;
  t.show({ source: `root = Flow([["a", "b"], ["a", "c"], ["b", "d"], ["c", "d"], ["b", "b"]])` });
  const s = await t.viewer().until(/↺|VIEWER-EXITED/);
  expect(s).toContain("· b ↺");
  expect(s).not.toContain("VIEWER-EXITED");
});

const CARD = `root = Stack([card, pick])
card = Card([words], "Card title")
words = Text("Some words in a card")
pick = Choice("Which store?", ["Redis", "Postgres"])`;

// tmux only cuts the old frame when a pane shrinks, so a whole box proves the viewer repainted.
const boxClosed = (s: string) => lines(s).some((l) => l.includes("╭") && l.includes("╮"));

test("shrinking the pane re-renders at the new size, and clicks land on what is drawn there", async () => {
  const t = box.current;
  t.show({ source: CARD });
  const v = t.viewer({ cols: 100, rows: 30 });
  await v.until("Redis");
  v.resize(44, 20);
  const s = await v.until((x) => boxClosed(x) && lines(x)[19]!.includes("[Prev]"));
  expect(lines(s)[0]).toContain("pairtty");
  expect(s).toContain("Redis");
  expect(widest(s)).toBeLessThanOrEqual(44);
  v.click("( ) Postgres");
  await v.until("(•) Postgres");
});

test("growing the pane re-renders out to the new width", async () => {
  const t = box.current;
  t.show({ source: CARD });
  const v = t.viewer({ cols: 60, rows: 20 });
  await v.until("Redis");
  v.resize(120, 30);
  const s = await v.until((x) => {
    const row = lines(x).find((l) => l.includes("╮"));
    return !!row && Bun.stringWidth(row) > 100 && lines(x)[29]!.includes("[Prev]");
  });
  expect(s).toContain("Card title");
});

test("a comment box with text survives a resize, rewrapped, and sends all of it", async () => {
  const t = box.current;
  const text = "resize ｄｏｅｓ ｎｏｔ ｂｒｅａｋ ｉｔ and the whole sentence comes back in one piece";
  t.show({ source: CARD });
  const v = t.viewer({ cols: 100, rows: 30 });
  await v.until("Redis");
  v.keys("Tab");
  await v.until("▌");
  v.keys("c");
  await v.until("[Cancel]");
  v.type(text);
  await v.until(text);

  v.resize(44, 20);
  const s = await v.until((x) => lines(x).some((l) => l.includes("[Cancel]") && l.trimEnd().endsWith("╯")) && lines(x)[19]!.includes("[Prev]"));
  expect(widest(s)).toBeLessThanOrEqual(44);
  const rows = lines(s)
    .map((l) => /│ (.*?) *│\s*$/.exec(l)?.[1])
    .filter((row) => row !== undefined && !row.includes("Some words") && !row.includes("Card title"));
  expect(rows.length).toBeGreaterThan(1);
  expect(rows.join("").replaceAll(" ", "")).toBe(text.replaceAll(" ", ""));
  expect(v.modes().cursor).toBe(true);

  v.resize(100, 30);
  await v.until(text);
  v.keys("Enter");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", text }]);
});

const SMALL_SIZES = [
  [10, 4],
  [2, 2],
];

const drawn = (v: Viewer) => v.until((s) => s.trim().length > 0 && !s.includes("  No doc"));

for (const name of NAMES) {
  for (const [cols, rows] of SMALL_SIZES) {
    test(`${name} in a ${cols}x${rows} pane scrolls and quits cleanly`, async () => {
      const t = box.current;
      t.show({ file: example(name) });
      const v = t.viewer({ cols, rows });
      await drawn(v);
      v.keys("G");
      v.keys("g");
      v.keys("Tab");
      v.keys("q");
      v.resize(80, 10);
      expect(await v.exit()).toBe(0);
    });
  }
}

test("a box stays usable in a 10x4 pane, and comes back whole when the pane grows", async () => {
  const t = box.current;
  t.show({ source: CARD });
  const v = t.viewer({ cols: 100, rows: 30 });
  await v.until("Redis");
  v.keys("c");
  await v.until("[Cancel]");
  v.type("tiny");
  await v.until("tiny");
  v.resize(10, 4);
  await v.until((s) => lines(s).length <= 5 && !s.includes("tiny"));
  v.type("!");
  v.resize(100, 30);
  await v.until("tiny!");
  v.keys("Enter");
  expect(await t.pollFeedback()).toMatchObject([{ kind: "comment", statementId: "root", text: "tiny!" }]);
});

test("an Image without kitty support draws a labelled box with the file name and size", async () => {
  const t = box.current;
  t.show({ file: example("media") });
  const v = t.viewer();
  const s = await v.until("brush stroke");
  expect(s).toContain(`pairtty.png ${PNG_SIZE}`);
  expect(s).toContain("┌─image");
  expect(s).not.toContain(PLACEHOLDER);
});

test("a terminal that does not answer the kitty query gets the labelled box, with no PAIRTTY_IMAGES set", async () => {
  const t = box.current;
  t.show({ file: example("media") });
  const v = t.viewer({ env: { PAIRTTY_IMAGES: undefined } });
  const s = await v.until("brush stroke");
  expect(s).toContain("pairtty.png");
  expect(s).not.toContain(PLACEHOLDER);
});

test("PAIRTTY_IMAGES=1 writes placeholder rows whose truecolor foreground encodes the image", async () => {
  const t = box.current;
  t.show({ file: example("media") });
  const v = t.viewer({ env: { PAIRTTY_IMAGES: "1" } });
  const s = await v.until("brush stroke", 5000, v.styled);
  expect(lines(s).filter((l) => l.includes(PLACEHOLDER)).length).toBeGreaterThanOrEqual(3);
  expect(s).toMatch(/\x1b\[38;2;\d+;\d+;\d+m\u{10EEEE}/u);
  expect(s).not.toContain("┌─image");
});

test("placeholder rows scroll with the text", async () => {
  const t = box.current;
  const png = t.file("work/doc.oui", "");
  copyFileSync(PNG, join(dirname(png), "pic.png"));
  const tail = JSON.stringify(Array.from({ length: 40 }, (_, i) => `row ${i}`));
  t.show({ source: `root = Stack([pic, tail])\npic = Image("${join(dirname(png), "pic.png")}", "A caption")\ntail = List(${tail})` });
  const v = t.viewer({ cols: 100, rows: 12, env: { PAIRTTY_IMAGES: "1" } });
  const count = (s: string) => lines(s).filter((l) => l.includes(PLACEHOLDER)).length;
  const before = count(await v.until((s) => count(s) > 3, 5000, v.styled));
  v.wheel("down");
  await v.until((s) => count(s) === before - 3, 5000, v.styled);
});

test("show refuses a relative image path that does not exist, with the file and line, and stores nothing", () => {
  const t = box.current;
  const doc = t.file("work/doc.oui", `root = Stack([note, pic])\nnote = Text("words")\npic = Image("assets/missing.png")\n`);
  const r = t.cli(["show", doc]);
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/doc\.oui:3: .*missing\.png/);
  expect(t.sessions()).toEqual([]);
});

test("show refuses an image that is not a PNG", () => {
  const t = box.current;
  t.file("work/fake.png", "this is not a png");
  const doc = t.file("work/doc.oui", `root = Image("fake.png")\n`);
  const r = t.cli(["show", doc]);
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/doc\.oui:1: .*fake\.png/);
  expect(t.sessions()).toEqual([]);
});

test.failing("show refuses an image path that is a directory, with the file and line and no stack trace", () => {
  const t = box.current;
  t.file("work/shots/keep.txt", "");
  const doc = t.file("work/doc.oui", `root = Image("shots")\n`);
  const r = t.cli(["show", doc]);
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/doc\.oui:1: .*not a PNG file: .*shots/);
  expect(r.err).not.toContain("EISDIR");
  expect(t.sessions()).toEqual([]);
});

test("a relative image path resolves against the .oui file, not the working directory", async () => {
  const t = box.current;
  const doc = t.file("work/doc.oui", `root = Image("assets/pic.png", "A caption")\n`);
  mkdirSync(join(dirname(doc), "assets"));
  copyFileSync(PNG, join(dirname(doc), "assets/pic.png"));
  t.show({ file: doc });
  const v = t.viewer();
  expect(await v.until("A caption")).toContain(`pic.png ${PNG_SIZE}`);
});

const drawnOrGone = (v: Viewer, text: string) => v.until((s) => s.includes(text) || s.includes("VIEWER-EXITED"));

test("Markdown draws setext headings, lazy list lines, a quote of two paragraphs, escapes and links", async () => {
  const t = box.current;
  const md = [
    "Setext title",
    "===",
    "",
    "Second level",
    "---",
    "",
    "A paragraph in",
    "2024. The year stays prose.",
    "1. but one starts a list",
    "   continued lazily here",
    "",
    "> quoted first",
    ">",
    "> quoted second",
    "",
    "Escapes: \\*not bold\\* and \\_plain\\_ and a\\qb.",
    'Auto <https://example.com/a_b> link, [same](https://x.test "Title") and [https://y.test](https://y.test).',
    "Unclosed `code and *emph",
  ].join("\n");
  t.show({ source: `root = Markdown(${JSON.stringify(md)})` });
  const v = t.viewer({ cols: 90, rows: 30 });
  const s = await v.until("Unclosed");
  const at = (text: string) => lines(s).findIndex((l) => l.includes(text));
  expect(lines(s)[at("Setext title") + 1]).toMatch(/^ +━+$/);
  expect(s).toContain("▍ Second level");
  expect(s).toContain("A paragraph in 2024. The year stays prose.");
  expect(s).toContain("1. but one starts a list continued lazily here");
  expect(
    lines(s)
      .slice(at("quoted first"), at("quoted second") + 1)
      .map((l) => l.trim()),
  ).toEqual(["▌ quoted first", "▌", "▌ quoted second"]);
  expect(s).toContain("Escapes: *not bold* and _plain_ and a\\qb.");
  expect(s.replace(/\n\s*/g, " ")).toContain("Auto https://example.com/a_b link, same (https://x.test) and https://y.test.");
  expect(s).toContain("Unclosed `code and *emph");
});

test("Code colours strings and numbers apart from the words around them", async () => {
  const t = box.current;
  const STRING = "38;2;158;206;106";
  const NUMBER = "38;2;187;154;247";
  const code = ["const name = 'single' + \"double\" + `tick`;", "let n = 42 + 3.5e-2;", 'let open = "never closed'].join("\n");
  t.show({ source: `root = Code("ts", ${JSON.stringify(code)}, "strings.ts")` });
  const v = t.viewer();
  const s = await v.until("never closed", undefined, v.styled);
  for (const literal of ["'single'", '"double"', "`tick`", '"never closed']) expect(s).toContain(`\x1b[${STRING}m${literal}`);
  for (const literal of ["42", "3.5e-2"]) expect(s).toContain(`\x1b[${NUMBER}m${literal}`);
  expect(s).not.toContain(`\x1b[${STRING}mname`);
});

test("a Flow cycle draws the edge back with its own arrowhead, top-down and left-to-right", async () => {
  const t = box.current;
  t.show({ source: `root = Flow([["a", "b", "go"], ["b", "a", "back"]], [["a", "ＳＴＡＲＴ"], ["b", "End"]])` });
  const v = t.viewer();
  let s = await v.until("back");
  expect(s).toContain("│ ＳＴＡＲＴ │");
  expect(s).toContain("▼");
  expect(s).toContain("▲");
  t.show({ source: `root = Flow([["a", "b"], ["b", "c"], ["c", "a", "again"]], null, "LR")` });
  s = await v.until("again");
  expect(s).toContain("▶");
  expect(s).toContain("◀");
});

test("a Flow edge from a node to itself is listed under the diagram, not drawn", async () => {
  const t = box.current;
  t.show({ source: `root = Flow([["a", "a", "retry"]], [["a", "Worker"]])` });
  const s = await t.viewer().until("↺");
  expect(s).toContain("│ Worker │");
  expect(s).toContain("· Worker ↺ retry");
});

test("an image file deleted after show does not stop a viewer that draws images", async () => {
  const t = box.current;
  const png = t.file("work/pic.png", "");
  copyFileSync(PNG, png);
  t.show({ source: `root = Stack([pic, after])\npic = Image("${png}", "A caption")\nafter = Text("text after the image")` });
  rmSync(png);
  const v = t.viewer({ env: { PAIRTTY_IMAGES: "1" } });
  const s = await drawnOrGone(v, "text after the image");
  expect(s).toContain("A caption");
  expect(s).not.toContain("VIEWER-EXITED");
  v.keys("q");
  expect(await v.exit()).toBe(0);
});
