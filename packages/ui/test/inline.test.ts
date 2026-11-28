import { expect, test } from "bun:test";
import { inline } from "../src/text/inline.model.ts";

test("a backslash before *, _ or ` writes the character as plain text", () => {
  expect(inline("\\*\\*x\\*\\*")).toEqual([{ text: "**x**" }]);
  expect(inline("a \\_b\\_ c")).toEqual([{ text: "a _b_ c" }]);
  expect(inline("\\`x\\`")).toEqual([{ text: "`x`" }]);
  expect(inline("\\\\_x_")).toEqual([{ text: "\\" }, { text: "x", italic: true }]);
});

test("bold and em stop at a line break", () => {
  expect(inline("**a\nb**")).toEqual([{ text: "**a\nb**" }]);
  expect(inline("_a\nb_")).toEqual([{ text: "_a\nb_" }]);
});

test("an escape sits beside markup without merging into it", () => {
  expect(inline("\\* **b** \\_")).toEqual([{ text: "* " }, { text: "b", bold: true }, { text: " _" }]);
  expect(inline("**5 \\* 3** _a\\_b_")).toEqual([{ text: "5 * 3", bold: true }, { text: " " }, { text: "a_b", italic: true }]);
  expect(inline("**a \\** b** and _c\\_ d_")).toEqual([{ text: "a ** b", bold: true }, { text: " and " }, { text: "c_ d", italic: true }]);
});

test("an opener with no closer on its line stays literal and a later span still draws", () => {
  expect(inline("_a **b** c")).toEqual([{ text: "_a " }, { text: "b", bold: true }, { text: " c" }]);
  expect(inline("**a _b_ c")).toEqual([{ text: "**a " }, { text: "b", italic: true }, { text: " c" }]);
});

test("many openers that never close scan in linear time", () => {
  const unclosed = " _a_a".repeat(4000);
  let start = performance.now();
  const plain = inline(unclosed);
  expect(performance.now() - start).toBeLessThan(100);
  expect(plain).toEqual([{ text: unclosed }]);

  start = performance.now();
  const bolds = inline(" **a".repeat(7000));
  expect(performance.now() - start).toBeLessThan(100);
  expect(bolds).toHaveLength(7001);
  expect(bolds[1]).toEqual({ text: "a ", bold: true });
});
