import { expect, test } from "bun:test";
import { useSandbox, type Cell, type Pane, type Sandbox } from "../src/harness.ts";

const box = useSandbox();
const SLOW_LINK_GAP_MS = 100;
const SEPARATE_READS_MS = 60;

const NOTE = `root = Text("a short doc")`;
const footer = (screen: string) =>
  screen
    .split("\n")
    .filter((l) => l.trim())
    .at(-1)!;
const position = (screen: string) => /(\d+\/\d+)/.exec(screen.split("\n")[0]!)?.[1];

function rows(screen: string): string[] {
  const lines = screen.split("\n");
  const top = lines.findIndex((l) => l.includes("╭"));
  const bottom = lines.findIndex((l, i) => i > top && l.includes("╰"));
  if (top < 0 || bottom < 0) return [];
  return lines.slice(top + 1, bottom).map((l) => /│ (.*?) *│/.exec(l)?.[1] ?? "");
}

const borderEnd = (line: string) => Bun.stringWidth(line.slice(0, Math.max(line.lastIndexOf("│"), line.lastIndexOf("╮"), line.lastIndexOf("╯")) + 1));

function boxLines(screen: string): string[] {
  const lines = screen.split("\n");
  const top = lines.findIndex((l) => l.includes("╭"));
  const bottom = lines.findIndex((l, i) => i > top && l.includes("╰"));
  return lines.slice(top, bottom + 1);
}

function charAt(screen: string, cell: Cell): string {
  let x = 0;
  for (const { segment } of new Intl.Segmenter().segment(screen.split("\n")[cell.y] ?? "")) {
    if (x === cell.x) return segment;
    x += Bun.stringWidth(segment);
  }
  return "";
}

const caretShown = (v: Pane) => v.until(() => v.modes().cursor);

async function commentBox(t: Sandbox, opts: { cols?: number; rows?: number } = {}) {
  t.show({ source: NOTE });
  const v = t.viewer(opts);
  await v.until("a short doc");
  v.keys("c");
  await caretShown(v);
  return v;
}

async function inputBox(t: Sandbox, multiline: boolean) {
  t.show({ source: `root = Input("Answer?", "placeholder", ${multiline})` });
  const v = t.viewer();
  await v.until("Answer?");
  v.keys("Tab");
  await v.until("▌");
  v.keys("Enter");
  await caretShown(v);
  return v;
}

test("Enter sends the box's text as feedback and closes the box", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("sent with enter");
  await v.until("sent with enter");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toMatchObject({ statementId: "root", kind: "comment", text: "sent with enter" });
  await v.until(() => !v.modes().cursor);
  expect(rows(v.screen())).toEqual([]);
});

for (const [what, open, reopen] of [
  ["a comment box", (t: Sandbox) => commentBox(t), "c"],
  [
    "an ask box",
    async (t: Sandbox) => {
      t.show({ source: NOTE });
      const v = t.viewer();
      await v.until("a short doc");
      v.keys("a");
      await caretShown(v);
      return v;
    },
    "a",
  ],
] as const) {
  test(`Esc cancels ${what}: its text is discarded and the agent receives only what is sent afterwards`, async () => {
    const t = box.current;
    const v = await open(t);
    v.type("do not send this");
    await v.until("do not send this");
    v.keys("Escape");
    await v.until(() => !v.modes().cursor);
    expect(v.screen()).not.toContain("do not send this");
    v.keys(reopen);
    await caretShown(v);
    expect(v.screen()).not.toContain("do not send this");
    v.type("second try");
    v.keys("Enter");
    expect((await t.onlyFeedback()).text).toBe("second try");
  });
}

test("Esc cancels an Input: its text is gone and the agent receives only what is sent afterwards", async () => {
  const t = box.current;
  const v = await inputBox(t, false);
  v.type("do not send this");
  await v.until("do not send this");
  v.keys("Escape");
  await v.until(() => !v.modes().cursor);
  const s = v.screen();
  expect(s).not.toContain("do not send this");
  expect(s).toContain("placeholder");
  v.keys("Enter");
  await caretShown(v);
  v.type("second try");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toMatchObject({ kind: "input", text: "second try" });
});

test("keys that are commands elsewhere are plain text in a box", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("q j k [ ] g G c a s b");
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("q j k [ ] g G c a s b");
  expect(v.screen()).toContain("a short doc");
});

for (const [key, label] of [
  ["C-j", "Ctrl-J"],
  ["M-Enter", "Alt-Enter"],
]) {
  test(`${label} breaks a line in a comment box without sending`, async () => {
    const t = box.current;
    const v = await commentBox(t);
    v.type("first");
    v.keys(key!);
    v.type("second");
    const s = await v.until((x) => rows(x).length === 2 && rows(x)[1] === "second");
    expect(rows(s)).toEqual(["first", "second"]);
    v.keys("Enter");
    expect((await t.onlyFeedback()).text).toBe("first\nsecond");
  });

  test(`${label} breaks a line in an ask box`, async () => {
    const t = box.current;
    t.show({ source: NOTE });
    const v = t.viewer();
    await v.until("a short doc");
    v.keys("a");
    await caretShown(v);
    v.type("first");
    v.keys(key!);
    v.type("second");
    v.keys("Enter");
    expect(await t.onlyFeedback()).toMatchObject({ kind: "ask", text: "first\nsecond" });
  });

  test(`${label} breaks a line in a multiline Input`, async () => {
    const t = box.current;
    const v = await inputBox(t, true);
    v.type("first");
    v.keys(key!);
    v.type("second");
    v.keys("Enter");
    expect(await t.onlyFeedback()).toMatchObject({ kind: "input", text: "first\nsecond" });
  });

  test(`${label} neither breaks a line nor sends in a single-line Input`, async () => {
    const t = box.current;
    const v = await inputBox(t, false);
    v.type("first");
    v.keys(key!);
    v.type("second");
    await v.until("second");
    expect(t.feedback()).toEqual([]);
    v.keys("Enter");
    const { text } = await t.onlyFeedback();
    expect(text).not.toContain("\n");
    expect(text.startsWith("first")).toBe(true);
    expect(text.endsWith("second")).toBe(true);
  });
}

test("a long line wraps at the pane width and is sent as one unbroken line", async () => {
  const t = box.current;
  const cols = 60;
  const v = await commentBox(t, { cols });
  const text = "0123456789".repeat(20);
  v.type(text);
  const s = await v.until((x) => rows(x).join("") === text);
  const r = rows(s);
  expect(r.length).toBeGreaterThan(2);
  for (const row of r.slice(0, -1)) expect(row.length).toBe(r[0]!.length);
  expect(r[0]!.length).toBeGreaterThan(cols * 0.7);
  for (const line of s.split("\n")) expect(Bun.stringWidth(line)).toBeLessThanOrEqual(cols);
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe(text);
});

test("resizing the pane rewraps the box at the new width and keeps the text", async () => {
  const t = box.current;
  const v = await commentBox(t, { cols: 100 });
  const text = "0123456789".repeat(20);
  v.type(text);
  const wide = rows(await v.until((x) => rows(x).join("") === text));
  v.resize(50, 30);
  const s = await v.until((x) => rows(x).join("") === text && rows(x).length > wide.length);
  expect(rows(s)[0]!.length).toBeLessThan(50);
  for (const line of s.split("\n")) expect(Bun.stringWidth(line)).toBeLessThanOrEqual(50);
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe(text);
});

for (const cols of [40, 41]) {
  test(`wide characters count as two cells when wrapping in a ${cols}-column pane`, async () => {
    const t = box.current;
    const v = await commentBox(t, { cols });
    const text = "ＷＩＤＥ".repeat(15);
    v.type(text);
    const s = await v.until((x) => rows(x).join("") === text);
    const r = rows(s);
    expect(r.length).toBeGreaterThan(1);
    for (const row of r) expect(Bun.stringWidth(row) % 2).toBe(0);
    const widest = Math.max(...r.map((row) => Bun.stringWidth(row)));
    expect(widest).toBeGreaterThan(cols * 0.6);
    const ends = new Set(boxLines(s).map(borderEnd));
    expect(ends.size).toBe(1);
    expect([...ends][0]!).toBeLessThanOrEqual(cols);
    v.keys("Enter");
    expect((await t.onlyFeedback()).text).toBe(text);
  });
}

test("the terminal caret sits after typed wide characters, two cells each", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("ＯＮＥＴＷＯ");
  await v.until("ＯＮＥＴＷＯ");
  const at = v.locate("ＯＮＥＴＷＯ");
  expect(v.modes().cursor).toBe(true);
  expect(v.caret()).toEqual({ x: at.x - 1 + 12, y: at.y - 1 });
});

test("the caret counts narrow and wide characters by their own widths", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("aＷb");
  await v.until("aＷb");
  const at = v.locate("aＷb");
  const y = at.y - 1;
  const start = at.x - 1;
  expect(v.caret()).toEqual({ x: start + 4, y });
  v.keys("Left");
  await v.until(() => v.caret().x === start + 3);
  v.keys("Left");
  await v.until(() => v.caret().x === start + 1);
  v.keys("Left");
  await v.until(() => v.caret().x === start);
  v.keys("Right", "Right");
  await v.until(() => v.caret().x === start + 3);
});

for (const [cols, what, text] of [
  [60, "a row exactly full of narrow characters", "x".repeat(50)],
  [60, "a row exactly full of wide characters", "Ｗ".repeat(25)],
  [61, "a row one cell short of full of wide characters", "Ｗ".repeat(25)],
] as const) {
  test(`after ${what} the caret is where the next character lands`, async () => {
    const t = box.current;
    const v = await commentBox(t, { cols });
    v.type(text);
    await v.until((x) => rows(x).join("") === text);
    const caret = v.caret();
    expect(caret.x).toBeLessThan(cols);
    v.type("Z");
    const s = await v.until((x) => rows(x).join("").includes("Z"));
    expect(charAt(s, caret)).toBe("Z");
  });
}

test("the caret keeps the row being typed on screen in a box taller than the pane", async () => {
  const t = box.current;
  const v = await commentBox(t, { cols: 40, rows: 10 });
  for (let i = 1; i <= 15; i++) {
    v.type(`line${i}`);
    v.keys("C-j");
  }
  v.type("lastrow");
  const s = await v.until("lastrow");
  const caret = v.caret();
  expect(caret.y).toBeGreaterThan(0);
  expect(caret.y).toBeLessThan(9);
  expect(s.split("\n")[caret.y]).toContain("lastrow");
  expect(v.modes().cursor).toBe(true);
});

type Step = { type: string } | { keys: string[] };
const T = (type: string): Step => ({ type });
const K = (...keys: string[]): Step => ({ keys });
const LEFT6 = K("Left", "Left", "Left", "Left", "Left", "Left");

const EDITS: [string, Step[], string][] = [
  ["Left moves back one character", [T("hello"), K("Left", "Left"), T("X")], "helXlo"],
  ["Right moves forward one character", [T("hello"), K("Left", "Left", "Left", "Right"), T("X")], "helXlo"],
  ["Left and Right step over a wide character whole", [T("ＡＢＣ"), K("Left", "Left", "Right"), T("X")], "ＡＢXＣ"],
  ["Home moves to the start of the line", [T("hello"), K("Home"), T("X")], "Xhello"],
  ["End moves to the end of the line", [T("hello"), K("Home", "End"), T("X")], "helloX"],
  ["Ctrl-A moves to the start of the line", [T("hello"), K("C-a"), T("X")], "Xhello"],
  ["Ctrl-E moves to the end of the line", [T("hello"), K("C-a", "C-e"), T("X")], "helloX"],
  ["Home stays on the current line of several", [T("ab"), K("C-j"), T("cd"), K("Home"), T("X")], "ab\nXcd"],
  ["End stays on the current line of several", [T("ab"), K("C-j"), T("cd"), K("Left", "Left", "Left", "Left", "End"), T("X")], "abX\ncd"],
  ["Backspace deletes the character before the caret", [T("hello"), K("BSpace", "BSpace"), T("X")], "helX"],
  ["Backspace works mid-text", [T("hello"), K("Left", "BSpace")], "helo"],
  ["Backspace deletes a wide character whole", [T("ＡＢＣ"), K("BSpace"), T("X")], "ＡＢX"],
  ["Backspace deletes an emoji whole", [T("a😀"), K("BSpace"), T("X")], "aX"],
  ["Delete deletes the character after the caret", [T("hello"), K("Home", "DC"), T("X")], "Xello"],
  ["Delete deletes a wide character whole", [T("ＡＢＣ"), K("Home", "DC"), T("X")], "XＢＣ"],
  ["Ctrl-W deletes the word before the caret", [T("one two three"), K("C-w"), T("X")], "one two X"],
  ["Ctrl-W takes the spaces after that word with it", [T("one two  "), K("C-w"), T("X")], "one X"],
  ["Ctrl-W deletes only up to the caret inside a word", [T("one two"), K("Left", "Left", "C-w"), T("X")], "one Xwo"],
  ["Ctrl-U deletes from the caret to the start", [T("hello world"), LEFT6, K("C-u"), T("X")], "X world"],
  ["Ctrl-K deletes from the caret to the end", [T("hello world"), LEFT6, K("C-k"), T("X")], "helloX"],
];

for (const [name, steps, expected] of EDITS) {
  test(`${name}: the agent receives the edited text`, async () => {
    const t = box.current;
    const v = await commentBox(t);
    for (const step of steps) {
      if ("type" in step) v.type(step.type);
      else v.keys(...step.keys);
    }
    v.keys("Enter");
    expect((await t.onlyFeedback()).text).toBe(expected);
  });
}

test("Up and Down move between wrapped rows, keeping the column", async () => {
  const t = box.current;
  const v = await commentBox(t, { cols: 60 });
  const text = "0123456789".repeat(13);
  v.type(text);
  const r = rows(await v.until((x) => rows(x).join("") === text));
  expect(r.length).toBe(3);
  const width = r[0]!.length;
  const tail = r[2]!.length;
  const end = v.caret();

  v.keys("Up");
  await v.until(() => v.caret().y === end.y - 1);
  expect(v.caret().x).toBe(end.x);
  v.keys("Up");
  await v.until(() => v.caret().y === end.y - 2);
  expect(v.caret().x).toBe(end.x);
  v.keys("Down");
  await v.until(() => v.caret().y === end.y - 1);
  expect(v.caret().x).toBe(end.x);

  v.type("X");
  v.keys("Enter");
  const at = width + tail;
  expect((await t.onlyFeedback()).text).toBe(text.slice(0, at) + "X" + text.slice(at));
});

test("a typed wide-character comment survives a character split across two reads", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("ＯＮＥ");
  await v.until("ＯＮＥ");
  v.bytes("ef", "bc");
  await Bun.sleep(SEPARATE_READS_MS);
  expect(v.screen()).not.toContain("�");
  v.bytes("b4");
  v.type("ＷＯ");
  await v.until("ＯＮＥＴＷＯ");
  const s = v.screen();
  expect(s).not.toContain("�");
  const at = v.locate("ＯＮＥＴＷＯ");
  expect(v.caret()).toEqual({ x: at.x - 1 + 12, y: at.y - 1 });
  expect(s).toContain("ＯＮＥＴＷＯ");
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("ＯＮＥＴＷＯ");
});

test("a paste with line breaks and command keys arrives in one piece and sends nothing until Enter", async () => {
  const t = box.current;
  const v = await commentBox(t);
  const text = "first line\nsecond q line\nthird";
  v.paste(text);
  const s = await v.until((x) => rows(x).at(-1) === "third");
  expect(rows(s)).toEqual(["first line", "second q line", "third"]);
  expect(t.feedback()).toEqual([]);
  v.type(" end");
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe(text + " end");
});

test("a paste split across two quick reads stays one paste: its line break does not send", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("\x1b[200~first");
  v.type("\rsecond\x1b[201~");
  const s = await v.until((x) => rows(x).at(-1) === "second");
  expect(rows(s)).toEqual(["first", "second"]);
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("first\nsecond");
});

test("a paste split across two reads 100 ms apart stays one paste: its line break does not send", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("\x1b[200~first");
  await Bun.sleep(SLOW_LINK_GAP_MS);
  v.type("\rsecond\x1b[201~");
  await v.until("second", 1500);
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("first\nsecond");
});

test("a paste goes in at the caret", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("ab");
  v.keys("Left");
  v.paste("PASTED");
  await v.until("aPASTEDb");
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("aPASTEDb");
});

test("a large multi-line paste of wide characters, split by the terminal into many reads, arrives whole and unsent", async () => {
  const t = box.current;
  const v = await commentBox(t, { cols: 80 });
  const text = Array.from({ length: 500 }, (_, i) => `ＷＩＤＥＬＩＮＥ${i}`).join("\n");
  v.paste(text);
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe(text);
});

test("a paste with a line break into a single-line Input stays on one line and sends once", async () => {
  const t = box.current;
  const v = await inputBox(t, false);
  v.paste("ＴＷＯ\nＤＡＹＳ");
  await v.until("ＤＡＹＳ");
  expect(t.feedback()).toEqual([]);
  v.keys("Enter");
  const { text, kind } = await t.onlyFeedback();
  expect(kind).toBe("input");
  expect(text).not.toContain("\n");
  expect(text.startsWith("ＴＷＯ")).toBe(true);
  expect(text.endsWith("ＤＡＹＳ")).toBe(true);
});

test("Tab moves on from a box and leaves it open with its text; coming back continues it", async () => {
  const t = box.current;
  t.show({ source: `root = Stack([alpha, bravo])\nalpha = Text("alpha text")\nbravo = Text("bravo text")` });
  const v = t.viewer();
  await v.until("bravo text");
  v.keys("Tab");
  await v.until("▌");
  v.keys("c");
  await caretShown(v);
  v.type("half written");
  await v.until("half written");
  v.keys("Tab");
  const s = await v.until(() => !v.modes().cursor);
  expect(s).toContain("half written");
  expect(t.feedback()).toEqual([]);
  v.keys("BTab");
  await v.until((x) => x.split("\n").some((l) => l.startsWith("▌") && l.includes("alpha text")));
  v.keys("c");
  await caretShown(v);
  v.type(" and done");
  await v.until("half written and done");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toMatchObject({ statementId: "alpha", text: "half written and done" });
});

test("a new doc does not pull you out of a comment box: the text stays, typing continues, and it goes to the doc you wrote on", async () => {
  const t = box.current;
  const v = await commentBox(t);
  const [written] = t.docIds();
  v.type("half written");
  await v.until("half written");
  const caret = v.caret();
  t.show({ source: `root = Text("the newer doc")` });
  const s = await v.until((x) => position(x) === "1/2");
  expect(s).toContain("half written");
  expect(s).toContain("a short doc");
  expect(s).not.toContain("the newer doc");
  expect(v.caret()).toEqual(caret);
  v.type(" and done");
  await v.until("half written and done");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toMatchObject({ docId: written, text: "half written and done" });
  v.keys("]");
  const n = await v.until("the newer doc");
  expect(position(n)).toBe("2/2");
});

test("a new doc does not discard text typed into an Input", async () => {
  const t = box.current;
  const v = await inputBox(t, false);
  const [written] = t.docIds();
  v.type("half an answer");
  await v.until("half an answer");
  t.show({ source: `root = Text("the newer doc")` });
  const s = await v.until((x) => position(x) === "1/2");
  expect(s).toContain("half an answer");
  expect(s).not.toContain("the newer doc");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toMatchObject({ docId: written, statementId: "root", kind: "input", text: "half an answer" });
});

test("a new doc does not discard a box you moved away from with Tab", async () => {
  const t = box.current;
  t.show({ source: `root = Stack([alpha, bravo])\nalpha = Text("alpha text")\nbravo = Text("bravo text")` });
  const v = t.viewer();
  await v.until("bravo text");
  v.keys("Tab");
  await v.until("▌");
  v.keys("c");
  await caretShown(v);
  v.type("half written");
  await v.until("half written");
  v.keys("Tab");
  await v.until(() => !v.modes().cursor);
  t.show({ source: `root = Text("the newer doc")` });
  const s = await v.until((x) => position(x) === "1/2");
  expect(s).toContain("half written");
  expect(s).not.toContain("the newer doc");
});

test("the footer says how many docs are newer while a box holds you on an older one", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("half written");
  await v.until("half written");
  t.show({ source: `root = Text("the newer doc")` });
  await v.until((x) => position(x) === "1/2");
  await v.until((x) => /\b1 newer doc\b/.test(footer(x)), 1500);
});

async function draftOnOlderDoc(t: Sandbox) {
  t.show({ source: `root = Text("the older doc")` });
  const v = t.viewer();
  await v.until("the older doc");
  v.keys("c");
  await v.until("comment on root");
  v.type("half written");
  await v.until("half written");
  t.show({ source: `root = Text("the newer doc")` });
  await v.until((x) => position(x) === "1/2");
  v.keys("Tab");
  return v;
}

test("a draft survives ] and [: back on its doc the text is there and sends to that doc", async () => {
  const t = box.current;
  const v = await draftOnOlderDoc(t);
  const id = t.docIds()[0];
  v.keys("]");
  const away = await v.until("the newer doc");
  expect(away).not.toContain("half written");
  v.keys("[");
  await v.until("the older doc");
  await v.until("half written");
  v.click("half written");
  v.keys("Enter");
  expect(await t.onlyFeedback()).toMatchObject({ kind: "comment", statementId: "root", text: "half written", docId: id });
});

test("a draft survives the footer's history buttons", async () => {
  const v = await draftOnOlderDoc(box.current);
  v.click("[Next]");
  await v.until("the newer doc");
  v.click("[Prev]");
  await v.until("the older doc");
  await v.until("half written");
});

test("a draft survives switching to another session and back", async () => {
  const t = box.current;
  t.show({ source: `root = Text("my doc")` });
  const v = t.viewer();
  await v.until("my doc");
  t.show({ source: `root = Text("their doc")` }, { session: "agent-b" });
  await v.until("● 1");
  v.keys("c");
  await v.until("comment on root");
  v.type("half written");
  await v.until("half written");
  v.keys("Tab");
  v.keys("s");
  await v.until("their doc");
  expect(v.screen()).not.toContain("half written");
  v.keys("s");
  await v.until("my doc");
  await v.until("half written");
});

test("an Input's unsent text survives leaving its doc", async () => {
  const t = box.current;
  t.show({ source: `root = Stack([ttl])\nttl = Input("TTL?", "e.g. 24h")` });
  t.show({ source: `root = Text("the newer doc")` });
  const v = t.viewer();
  await v.until("the newer doc");
  v.keys("[");
  await v.until("TTL?");
  v.click("e.g. 24h");
  v.type("48h");
  await v.until("48h");
  v.keys("Tab");
  v.keys("]");
  await v.until("the newer doc");
  v.keys("[");
  await v.until("TTL?");
  await v.until("48h");
});

test("an empty box is not kept: nothing comes back and new docs still follow", async () => {
  const t = box.current;
  t.show({ source: `root = Text("the older doc")` });
  t.show({ source: `root = Text("the newer doc")` });
  const v = t.viewer();
  await v.until("the newer doc");
  v.keys("[");
  await v.until("the older doc");
  v.keys("c");
  await v.until("comment on root");
  v.keys("Tab");
  v.keys("]");
  await v.until("the newer doc");
  v.keys("[");
  const s = await v.until("the older doc");
  expect(s).not.toContain("comment on root");
  v.keys("]");
  await v.until("the newer doc");
  t.show({ source: `root = Text("the newest doc")` });
  await v.until("the newest doc");
});

test("a draft on an older doc is on screen after switching session and back", async () => {
  const t = box.current;
  t.show({ source: `root = Text("the older doc")` });
  const v = t.viewer();
  await v.until("the older doc");
  v.keys("c");
  await v.until("comment on root");
  v.type("half written");
  await v.until("half written");
  t.show({ source: `root = Text("the newer doc")` });
  await v.until((x) => position(x) === "1/2");
  t.show({ source: `root = Text("their doc")` }, { session: "agent-b" });
  await v.until("● 1");
  v.keys("Tab");
  v.keys("s");
  await v.until("their doc");
  v.keys("s");
  const s = await v.until("half written");
  expect(s).toContain("the older doc");
});

test("a paste whose end marker never comes is pasted after a pause, into the box", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("\x1b[200~half");
  await v.until("half", 3000);
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("half");
});

test("a read that ends inside the paste start marker neither cancels the box nor runs commands", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("keep ");
  await v.until("keep");
  v.type("\x1b[20");
  await Bun.sleep(SLOW_LINK_GAP_MS);
  v.type("0~pasted\x1b[201~");
  await v.until("keep pasted");
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("keep pasted");
});

test("switching session and back returns to the doc on screen, not to an older doc with a draft", async () => {
  const t = box.current;
  const v = await draftOnOlderDoc(t);
  t.show({ source: `root = Text("their doc")` }, { session: "agent-b" });
  await v.until("● 1");
  v.keys("]");
  await v.until("the newer doc");
  v.keys("s");
  await v.until("their doc");
  v.keys("s");
  const s = await v.until("the newer doc");
  expect(position(s)).toBe("2/2");
  t.show({ source: `root = Text("the newest doc")` });
  await v.until("the newest doc");
});

test("a read that ends right after ESC [ of a paste neither cancels the box nor runs commands", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("keep ");
  await v.until("keep");
  v.type("\x1b[");
  await Bun.sleep(SLOW_LINK_GAP_MS);
  v.type("200~quit now\x1b[201~");
  await v.until("keep quit now");
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("keep quit now");
});

test("a paste with no field focused changes nothing and says to click a field", async () => {
  const t = box.current;
  t.show({ source: NOTE });
  const v = t.viewer();
  await v.until("a short doc");
  v.paste("stray text");
  const s = await v.until("click a field, then paste");
  expect(s).not.toContain("stray text");
  expect(t.feedback()).toEqual([]);
});

test("a paste onto a focused Input opens it with the pasted text, and Enter sends it", async () => {
  const t = box.current;
  t.show({ source: `root = Input("Answer?", "placeholder")` });
  const v = t.viewer();
  await v.until("Answer?");
  v.keys("Tab");
  await v.until("▌");
  v.paste("pasted answer");
  await v.until("pasted answer");
  await caretShown(v);
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("pasted answer");
});

test("Right and Delete at the end of the text, and keys the box has no use for, leave it as typed", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("abc");
  await v.until("abc");
  v.keys("Right", "DC", "F5", "IC", "PPage", "NPage");
  v.type("d");
  await v.until("abcd");
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("abcd");
});

test("terminal replies the viewer did not ask for are dropped, not typed into the box", async () => {
  const t = box.current;
  const v = await commentBox(t);
  v.type("\x1bP1$r0m\x1b\\");
  v.type("\x1b_Gi=31;OK\x1b\\");
  v.type("only this");
  const s = await v.until("only this");
  expect(rows(s)).toEqual(["only this"]);
  v.keys("Enter");
  expect((await t.onlyFeedback()).text).toBe("only this");
});
