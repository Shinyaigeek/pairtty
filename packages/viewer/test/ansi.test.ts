import { expect, test } from "bun:test";
import { invert } from "../src/ansi.ts";

const REV = "\x1b[7m";
const OFF = "\x1b[27m";

test("invert reverses only the cells in range, and again after a reset inside it", () => {
  expect(invert("abcdef", 1, 3, 10)).toBe(`a${REV}bc${OFF}def`);
  expect(invert("ab\x1b[0mcd", 1, 4, 10)).toBe(`a${REV}b\x1b[0m${REV}cd${OFF}`);
  expect(invert("日本語", 2, 4, 10)).toBe(`日${REV}本${OFF}語`);
});

test("invert pads a short line with reversed spaces up to the range end, never past the width", () => {
  expect(invert("ab", 1, 5, 10)).toBe(`a${REV}b   ${OFF}`);
  expect(invert("ab", 4, 6, 10)).toBe(`ab  ${REV}  ${OFF}`);
  expect(invert("ab", 0, 99, 4)).toBe(`${REV}ab  ${OFF}`);
});
