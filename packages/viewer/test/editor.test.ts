import { expect, test } from "bun:test";
import { editKey, emptyEditor, insert, layoutEditor, offsetAt, type Editor } from "../src/editor.model.ts";
import type { Key } from "@pairtty/ui/library.model";

const type = (e: Editor, ...ks: (Key | string)[]) =>
  ks.reduce((acc, k) => (typeof k === "string" ? insert(acc, k, true) : (editKey(acc, k, true, 10) ?? acc)), e);

test("typing, caret movement and deletion work on graphemes, not UTF-16 units", () => {
  let e = type(emptyEditor, "ＡＢＣ", { name: "left" }, { name: "left" }, "x");
  expect(e).toEqual({ text: "ＡxＢＣ", cursor: 2 });
  e = type(e, { name: "backspace" }, { name: "backspace" }, { name: "delete" });
  expect(e).toEqual({ text: "Ｃ", cursor: 0 });
  e = type(emptyEditor, "a👍🏽b", { name: "left" }, { name: "backspace" });
  expect(e.text).toBe("ab");
  e = type(emptyEditor, "one two", { name: "ctrl-w" });
  expect(e.text).toBe("one ");
  e = type(emptyEditor, "abc", { name: "ctrl-a" }, { name: "ctrl-k" });
  expect(e).toEqual({ text: "", cursor: 0 });
});

test("a single-line field turns pasted newlines into spaces and drops control bytes", () => {
  expect(insert(emptyEditor, "a\r\nb\x1b[Ac", false).text).toBe("a b[Ac");
  expect(insert(emptyEditor, "a\r\nb", true).text).toBe("a\nb");
  expect(editKey(emptyEditor, { name: "newline" }, false, 10)).toEqual(emptyEditor);
  expect(editKey(emptyEditor, { name: "enter" }, true, 10)).toBeNull();
});

test("layout wraps at cell width with wide chars as 2 cells, and the caret follows", () => {
  const l = layoutEditor({ text: "ＡＢＣＤＥＦ", cursor: 6 }, 10);
  expect(l.rows.map((r) => r.text)).toEqual(["ＡＢＣＤＥ", "Ｆ"]);
  expect(l.cursor).toEqual({ row: 1, col: 2 });
  expect(layoutEditor({ text: "ＡＢＣＤＥ", cursor: 5 }, 10)).toEqual({
    rows: [
      { text: "ＡＢＣＤＥ", start: 0, end: 5 },
      { text: "", start: 5, end: 5 },
    ],
    cursor: { row: 1, col: 0 },
  });
  expect(layoutEditor({ text: "ab\ncd", cursor: 2 }, 10).cursor).toEqual({ row: 0, col: 2 });
  expect(layoutEditor({ text: "ab\ncd", cursor: 3 }, 10).cursor).toEqual({ row: 1, col: 0 });
  expect(layoutEditor({ text: "ＡＢＣＤＥＦ", cursor: 5 }, 10).cursor).toEqual({ row: 1, col: 0 });
});

test("a click lands on the nearest boundary; the right half of a wide char is after it", () => {
  const l = layoutEditor({ text: "aＡb\nxyz", cursor: 0 }, 10);
  expect([0, 1, 2, 3, 4, 9].map((c) => offsetAt(l, 0, c))).toEqual([0, 1, 2, 2, 3, 3]);
  expect(offsetAt(l, 1, 2)).toBe(6);
  const e = type({ text: "abcd\nxy", cursor: 3 }, { name: "down" });
  expect(e.cursor).toBe(7);
});

test("right, end and up move the caret by grapheme and by line, and stop at the edges", () => {
  expect(type({ text: "a👍🏽b", cursor: 1 }, { name: "right" })).toEqual({ text: "a👍🏽b", cursor: 5 });
  expect(type({ text: "ab", cursor: 2 }, { name: "right" })).toEqual({ text: "ab", cursor: 2 });
  expect(type({ text: "ab\ncd", cursor: 0 }, { name: "end" }).cursor).toBe(2);
  expect(type({ text: "ab\ncd", cursor: 3 }, { name: "ctrl-e" }).cursor).toBe(5);
  expect(type({ text: "ab\ncd", cursor: 4 }, { name: "home" }).cursor).toBe(3);
  expect(type({ text: "abcd\nxy", cursor: 6 }, { name: "up" }).cursor).toBe(1);
  expect(type({ text: "abcd\nxy", cursor: 2 }, { name: "up" }).cursor).toBe(2);
  expect(type({ text: "abcd\nxy", cursor: 6 }, { name: "down" }).cursor).toBe(6);
  expect(type({ text: "abc", cursor: 3 }, { name: "delete" })).toEqual({ text: "abc", cursor: 3 });
  expect(type({ text: "abc", cursor: 2 }, { name: "ctrl-u" })).toEqual({ text: "c", cursor: 0 });
});
