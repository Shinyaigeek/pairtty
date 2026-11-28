import { expect, test } from "bun:test";
import { sliceCells } from "../src/text/width.model.ts";

test("sliceCells takes the characters that start inside a cell range, a wide one by its first cell", () => {
  expect(sliceCells("ＡＢＣab", 0, 2)).toBe("Ａ");
  expect(sliceCells("ＡＢＣab", 1, 4)).toBe("Ｂ");
  expect(sliceCells("ＡＢＣab", 2, 7)).toBe("ＢＣa");
  expect(sliceCells("ＡＢＣab", 6, Infinity)).toBe("ab");
  expect(sliceCells("éx", 0, 1)).toBe("é");
});
