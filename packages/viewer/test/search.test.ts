import { expect, test } from "bun:test";
import { findMatches, highlightLine } from "../src/search.view.ts";

test("matches ignore case, do not overlap, and name their line and content cells", () => {
  expect(findMatches(["Find the NEEDLE, needle", "none", "nEeDlE"], "needle")).toEqual([
    { line: 0, from: 9, to: 15 },
    { line: 0, from: 17, to: 23 },
    { line: 2, from: 0, to: 6 },
  ]);
  expect(findMatches(["aaaaa"], "aa")).toEqual([
    { line: 0, from: 0, to: 2 },
    { line: 0, from: 2, to: 4 },
  ]);
  expect(findMatches(["anything"], "")).toEqual([]);
});

test("a match on wide characters covers two cells each", () => {
  expect(findMatches(["x 日本語 y"], "日本語")).toEqual([{ line: 0, from: 2, to: 8 }]);
});

test("a word split by an SGR sequence still matches, at the cells it is drawn on", () => {
  expect(findMatches(["\x1b[1m日\x1b[31mne\x1b[0medle"], "NEEDLE")).toEqual([{ line: 0, from: 2, to: 8 }]);
});

test("adjacent matches are both drawn in reverse video, and the current one in bold as well", () => {
  const ranges = [
    { from: 0, to: 2, current: false },
    { from: 2, to: 4, current: true },
  ];
  expect(highlightLine("aaaa", ranges, 4)).toBe("\x1b[7maa\x1b[27m\x1b[1;7maa\x1b[27;22m");
});
