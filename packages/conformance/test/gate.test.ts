import { expect, test } from "bun:test";
import { scan } from "@pairtty/ui/lang/lang.model";
import { loadFixtures } from "../src/fixtures.repository.ts";

// The fixtures use their own component library, so `pairtty show` cannot take them whole. Its scan runs before any library is read, and it once refused 12 of these programs for syntax the spec allows.
test("pairtty's scan refuses no fixture program except the one that ends inside a string", () => {
  const refused = loadFixtures().cases.flatMap((c) => {
    const src = c.files["input.oui"] ?? (c.files["chunks.json"] ? (JSON.parse(c.files["chunks.json"]) as string[]).join("") : undefined);
    if (src === undefined) return [];
    const s = scan(src);
    return s.namedArg || s.tripleQuote || s.unclosed ? [c.id] : [];
  });
  expect(refused).toEqual(["streaming/006-truncated-string-escape"]);
});
