import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXAMPLES, exampleFiles, plainRender, ROOT, WIDTHS } from "./helpers.ts";

const DIR = join(ROOT, "packages/ui/test/golden");
const update = process.env.PAIRTTY_UPDATE_GOLDEN === "1";

describe("golden text renders of examples/", () => {
  for (const { name, src } of exampleFiles())
    for (const w of WIDTHS)
      test(`${name} @${w}`, () => {
        const got = plainRender(src, w, { baseDir: EXAMPLES }) + "\n";
        const file = join(DIR, `${name}.${w}.txt`);
        if (update) {
          mkdirSync(DIR, { recursive: true });
          writeFileSync(file, got);
        }
        if (!existsSync(file)) throw new Error(`${file} is missing; run \`bun run golden\` to create it`);
        expect(got).toBe(readFileSync(file, "utf8"));
      });
});
