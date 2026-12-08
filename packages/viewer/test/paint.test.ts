import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Doc, DocId } from "@pairtty/store/doc/doc.model";
import { imageFiles } from "@pairtty/ui/image.repository";
import type { Key } from "@pairtty/ui/library.model";
import { frame } from "../src/frame.view.ts";
import { changedRows, paint, type Painted } from "../src/paint.view.ts";
import { initial, type Event, type State } from "../src/state/state.model.ts";
import { reduce } from "../src/state/state.usecase.ts";
import { shownAfter } from "./terminal.ts";

const painted = (lines: string[], cursor: Painted["cursor"] = null, cols = 20): Painted => ({ cols, lines, cursor });
const ABC = painted(["a", "b", "c"]);

test("the first paint writes every row from the top, inside synchronized output", () => {
  expect(paint(null, ABC)).toBe("\x1b[?2026h\x1b[?25l\x1b[Ha\r\nb\r\nc\x1b[?25l\x1b[?2026l");
});

test("a frame equal to the one on screen writes nothing", () => {
  expect(paint(ABC, painted(["a", "b", "c"]))).toBe("");
});

test("only the rows that differ are written, each at its own row", () => {
  expect(paint(ABC, painted(["a", "B", "c"]))).toBe("\x1b[?2026h\x1b[?25l\x1b[2;1H\x1b[0mB\x1b[?25l\x1b[?2026l");
  expect(paint(ABC, painted(["A", "b", "C"]))).toBe("\x1b[?2026h\x1b[?25l\x1b[1;1H\x1b[0mA\x1b[3;1H\x1b[0mC\x1b[?25l\x1b[?2026l");
});

test("a caret that moves over unchanged rows writes only the caret", () => {
  const typing = painted(["a", "b", "c"], { row: 1, col: 4 });
  expect(paint(ABC, typing)).toBe("\x1b[?2026h\x1b[?25l\x1b[2;5H\x1b[?25h\x1b[?2026l");
  expect(paint(typing, painted(["a", "b", "c"], { row: 1, col: 4 }))).toBe("");
  expect(paint(typing, ABC)).toBe("\x1b[?2026h\x1b[?25l\x1b[?25l\x1b[?2026l");
});

test("a frame of another size is painted whole", () => {
  const whole = (next: Painted) => paint(null, next);
  const taller = painted(["a", "b", "c", "d"]);
  const wider = painted(["a", "b", "c"], null, 21);
  expect(paint(ABC, taller)).toBe(whole(taller));
  expect(paint(ABC, wider)).toBe(whole(wider));
});

const doc = (source: string, streaming: boolean): Doc => ({
  id: "d1" as DocId,
  session: "t",
  source,
  baseDir: "/",
  createdAt: "",
  ...(streaming ? { streaming: true as const } : {}),
});
const key = (k: Key): Event => ({ type: "key", key: k });
const ch = (c: string): Key => ({ name: "char", ch: c });

const SOURCE = readFileSync(join(import.meta.dir, "../../../examples/structured.oui"), "utf8");
const CHUNKS = SOURCE.match(/[^]{1,120}/g)!;

function streamed(): State[] {
  let s = initial({ cols: 100, rows: 30, images: false, files: imageFiles, session: "t", pinned: true });
  const states = [s];
  const step = (ev: Event) => states.push((s = reduce(s, ev).state));
  step({ type: "docs", ids: ["d1" as DocId] });
  CHUNKS.forEach((_, i) => step({ type: "loaded", doc: doc(CHUNKS.slice(0, i + 1).join(""), true) }));
  step({ type: "loaded", doc: doc(SOURCE, false) });
  for (const k of [ch("g"), ch("j"), { name: "tab" } as Key, ch("c"), ch("x"), { name: "escape" } as Key, ch("h"), { name: "escape" } as Key, ch("/"), ch("a")])
    step(key(k));
  return states;
}

const of = (s: State): Painted => ({ cols: s.cols, ...frame(s) });

test("painting each frame of a stream over the one before leaves on screen what a whole paint of it writes", () => {
  let before: Painted | null = null;
  let shown: string[] = [];
  let sizes = { diff: 0, whole: 0 };
  for (const s of streamed()) {
    const next = of(s);
    for (const line of next.lines) expect(line).toMatch(/\x1b\[0m(\x1b\[K)?$/);
    const bytes = paint(before, next);
    shown = shownAfter(shown, bytes);
    expect(shown).toEqual(next.lines);
    sizes = { diff: sizes.diff + bytes.length, whole: sizes.whole + paint(null, next).length };
    before = next;
  }
  expect(sizes.diff).toBeLessThan(sizes.whole);
});

test("a reader who scrolled up gets no row rewritten by a chunk that adds below the pane, apart from the footer", () => {
  const long = (n: number) => `root = List(${JSON.stringify(Array.from({ length: n }, (_, i) => `item ${i + 1}`))})`;
  let s = initial({ cols: 60, rows: 12, images: false, files: imageFiles, session: "t", pinned: true });
  s = reduce(s, { type: "docs", ids: ["d1" as DocId] }).state;
  s = reduce(s, { type: "loaded", doc: doc(long(40), true) }).state;
  s = reduce(s, key(ch("j"))).state;
  const next = reduce(s, { type: "loaded", doc: doc(long(50), true) }).state;
  expect(changedRows(of(s), of(next))).toEqual([11]);
});
