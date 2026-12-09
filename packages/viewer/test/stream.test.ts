import { expect, test } from "bun:test";
import type { Doc, DocId } from "@pairtty/store/doc/doc.model";
import { imageFiles } from "@pairtty/ui/image.repository";
import type { Key } from "@pairtty/ui/library.model";
import { frame } from "../src/frame.view.ts";
import { initial, type State } from "../src/state/state.model.ts";
import { reduce } from "../src/state/state.usecase.ts";

const ROWS = 10;
const BODY = ROWS - 2;
const doc = (source: string, streaming: boolean): Doc => ({
  id: "d1" as DocId,
  session: "t",
  source,
  baseDir: "/",
  createdAt: "",
  ...(streaming ? { streaming: true as const } : {}),
});
const chunk = (s: State, source: string) => reduce(s, { type: "loaded", doc: doc(source, true) }).state;
const ended = (s: State, source: string) => reduce(s, { type: "loaded", doc: doc(source, false) }).state;
const press = (s: State, ...keys: Key[]) => keys.reduce((t, key) => reduce(t, { type: "key", key }).state, s);
const ch = (c: string): Key => ({ name: "char", ch: c });

function opened(source: string, files: State["files"] = imageFiles): State {
  const s = initial({ cols: 60, rows: ROWS, images: { w: 9, h: 18 }, files, session: "t", pinned: true });
  return chunk(reduce(s, { type: "docs", ids: ["d1" as DocId] }).state, source);
}

const text = (s: State) => frame(s).lines.map((l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trimEnd());
const body = (s: State) =>
  text(s)
    .slice(1, -1)
    .map((l) => l.trim());
const header = (s: State) => text(s)[0]!;

const items = (name: string, n: number) => `${name} = List(${JSON.stringify(Array.from({ length: n }, (_, i) => `${name}-${i + 1}`))})\n`;
const ROOT = "root = Stack([intro, first, second])\n";

test("a reader who scrolled up keeps the same rows on screen when a chunk adds to the end of the doc", () => {
  const s = press(opened(ROOT + items("first", 20)), ch("j"), ch("j"), ch("j"));
  expect(body(s)[0]).toBe("• first-4");
  const next = chunk(s, ROOT + items("first", 20) + items("second", 20));
  expect(next.scroll).toBe(s.scroll);
  expect(body(next)).toEqual(body(s));
});

test("a reader who scrolled up stays on the statement at the top of the pane when a chunk draws another one above it", () => {
  const s = press(opened(ROOT + items("first", 20)), ch("j"), ch("j"), ch("j"));
  const next = chunk(s, `${ROOT + items("first", 20)}intro = Text("arrives late\\nand is three\\nlines tall")\n`);
  expect(next.scroll).toBe(s.scroll + 4);
  expect(body(next)).toEqual(body(s));
});

test("a reader at the end of a stream follows it: each chunk leaves the newest row at the bottom of the pane", () => {
  const short = opened(ROOT + items("first", 3));
  expect(body(short).filter(Boolean)).toHaveLength(3);
  const grown = chunk(short, ROOT + items("first", 20));
  expect(body(grown).at(-1)).toBe("• first-20");
  expect(grown.scroll).toBe(20 - BODY);
  const more = chunk(grown, ROOT + items("first", 20) + items("second", 5));
  expect(body(more).at(-1)).toBe("• second-5");
});

test("the chunk that ends the stream is followed too, and a replace of the finished doc is not", () => {
  const all = ROOT + items("first", 20) + items("second", 5);
  const end = ended(press(opened(ROOT + items("first", 20)), ch("G")), all);
  expect(end.doc?.streaming).toBeUndefined();
  expect(body(end).at(-1)).toBe("• second-5");
  const longer = ended(end, all.replace('"second-5"', '"second-5", "second-6"'));
  expect(longer.scroll).toBe(end.scroll);
  expect(body(longer).at(-1)).toBe("• second-5");
});

test("scrolling up one row stops following, and going back to the end follows again", () => {
  const s = press(chunk(opened(ROOT + items("first", 3)), ROOT + items("first", 20)), ch("k"));
  const held = chunk(s, ROOT + items("first", 20) + items("second", 5));
  expect(body(held)).toEqual(body(s));
  const back = chunk(press(held, ch("G")), ROOT + items("first", 20) + items("second", 9));
  expect(body(back).at(-1)).toBe("• second-9");
});

test("the header marks a doc whose stream is open, and stops when the stream ends", () => {
  const s = opened(`root = Text("so far")\n`);
  expect(header(s)).toContain("▸ streaming");
  const end = ended(s, `root = Text("so far")\n`);
  expect(end).not.toBe(s);
  expect(header(end)).not.toContain("streaming");
});

const UNKNOWN = `root = Stack([a, b, c])\na = Text("one")\nb = Nope("x")\nc = Text("three")\n`;

test("while a stream is open an unknown component is named under the doc, and the finished doc is drawn as an error", () => {
  const s = opened(UNKNOWN);
  expect(body(s).filter(Boolean)).toEqual(["one", "three", "▌ ⚠ 1 problem in what has arrived", "▌ b: unknown component `Nope`"]);
  const end = ended(s, UNKNOWN);
  expect(body(end)[0]).toBe("▌ ✗ This doc could not be drawn");
  expect(body(end).join("\n")).toContain('Unknown component "Nope"');
});

const unreadable: State["files"] = {
  exists: () => true,
  pngSize: () => {
    throw new Error("EACCES");
  },
};

test("while a stream is open a component that throws leaves the rest of the doc on screen", () => {
  const s = opened(`root = Stack([a, b, c])\na = Text("one")\nb = Image("/shot.png")\nc = Text("three")\n`, unreadable);
  expect(body(s).filter(Boolean)).toEqual(["one", "three", "▌ ⚠ 1 problem in what has arrived", "▌ b: Image could not be drawn: EACCES"]);
  expect(reduce(s, { type: "key", key: ch("q") }).effects).toEqual([{ type: "quit" }]);
});

test("a reader at the top of a doc sees what a replace puts above its first statement", () => {
  const s = opened("root = Stack([first])\n" + items("first", 20));
  expect(s.scroll).toBe(0);
  const next = ended(s, 'root = Stack([intro, first])\nintro = Text("new at the top")\n' + items("first", 20));
  expect(next.scroll).toBe(0);
  expect(body(next)[0]).toBe("new at the top");
});

test("a control character in a title or in a problem's message is not written to the terminal", () => {
  const s = reduce(opened('root = Stack([a])\na = Nope("x")\n'), {
    type: "loaded",
    doc: { ...doc('root = Stack([a])\na = Nope("x")\n', true), title: "a\x1b[2Jb" },
  }).state;
  expect(frame(s).lines[0]).toContain("a�[2Jb");
});
