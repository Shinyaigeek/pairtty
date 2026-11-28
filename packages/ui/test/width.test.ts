import { expect, test } from "bun:test";
import { sliceCells } from "../src/text/width.model.ts";

test("sliceCells takes the characters that start inside a cell range, a wide one by its first cell", () => {
  expect(sliceCells("日本語ab", 0, 2)).toBe("日");
  expect(sliceCells("日本語ab", 1, 4)).toBe("本");
  expect(sliceCells("日本語ab", 2, 7)).toBe("本語a");
  expect(sliceCells("日本語ab", 6, Infinity)).toBe("ab");
  expect(sliceCells("éx", 0, 1)).toBe("é");
});
