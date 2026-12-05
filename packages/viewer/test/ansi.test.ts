import { expect, test } from "bun:test";
import { invert, sgr } from "../src/ansi.view.ts";

const REV = "\x1b[7m";
const OFF = "\x1b[27m";

test("invert reverses only the cells in range, and again after a reset inside it", () => {
  expect(invert("abcdef", 1, 3, 10)).toBe(`a${REV}bc${OFF}def`);
  expect(invert("ab\x1b[0mcd", 1, 4, 10)).toBe(`a${REV}b\x1b[0m${REV}cd${OFF}`);
  expect(invert("１２３", 2, 4, 10)).toBe(`１${REV}２${OFF}３`);
});

test("a bold invert sets bold with reverse, re-sets both after a reset inside, and at its end leaves the line's own bold or dim on", () => {
  const BOLD = "\x1b[1;7m";
  expect(invert("abcdef", 1, 3, 10, true)).toBe(`a${BOLD}bc\x1b[27;22mdef`);
  expect(invert("ab\x1b[0mcd", 1, 4, 10, true)).toBe(`a${BOLD}b\x1b[0m${BOLD}cd\x1b[27;22m`);
  expect(invert("\x1b[1mabc\x1b[0m", 1, 2, 10, true)).toBe(`\x1b[1ma${BOLD}b${OFF}c\x1b[0m`);
  expect(invert("\x1b[2mabc", 0, 1, 10, true)).toBe(`\x1b[2m${BOLD}a\x1b[27;22;2mbc`);
  expect(invert("\x1b[38;2;1;2;3mabc", 0, 1, 10, true)).toBe(`\x1b[38;2;1;2;3m${BOLD}a\x1b[27;22mbc`);
  expect(invert("\x1b[1;22mabc", 0, 1, 10, true)).toBe(`\x1b[1;22m${BOLD}a\x1b[27;22mbc`);
});

test("invert pads a short line with reversed spaces up to the range end, never past the width", () => {
  expect(invert("ab", 1, 5, 10)).toBe(`a${REV}b   ${OFF}`);
  expect(invert("ab", 4, 6, 10)).toBe(`ab  ${REV}  ${OFF}`);
  expect(invert("ab", 0, 99, 4)).toBe(`${REV}ab  ${OFF}`);
});

test("sgr takes a palette name or a #rrggbb colour, ignores anything else, and adds each flag", () => {
  expect(sgr("#0a0B0c", "#ffffff")).toBe("\x1b[0;38;2;10;11;12;48;2;255;255;255m");
  expect(sgr("not-a-colour", "#12345")).toBe("\x1b[0m");
  expect(sgr(undefined, undefined, { bold: true, dim: true, italic: true, underline: true })).toBe("\x1b[0;1;2;3;4m");
});
