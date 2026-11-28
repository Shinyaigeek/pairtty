import { describe, expect, test } from "bun:test";
import chalk from "chalk";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTheme } from "../src/palette.model.ts";
import { imageFiles } from "../src/image.repository.ts";
import { renderDoc } from "../src/render/render.view.tsx";
import { EXAMPLES, exampleFiles, plainRender, ROOT, WIDTHS } from "./helpers.ts";

const DIR = join(ROOT, "packages/ui/test/golden");
const update = process.env.PAIRTTY_UPDATE_GOLDEN === "1";

function golden(file: string, got: string) {
  if (update) {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(file, got);
  }
  if (!existsSync(file)) throw new Error(`${file} is missing; run \`bun run golden\` to create it`);
  expect(got).toBe(readFileSync(file, "utf8"));
}

describe("golden text renders of examples/", () => {
  for (const { name, src } of exampleFiles())
    for (const w of WIDTHS) test(`${name} @${w}`, () => golden(join(DIR, `${name}.${w}.txt`), plainRender(src, w, { baseDir: EXAMPLES }) + "\n"));
});

test("code @80 in the light theme, with colour", () => {
  const level = chalk.level;
  chalk.level = 3;
  setTheme("light");
  try {
    const src = exampleFiles().find((f) => f.name === "code")!.src;
    golden(join(DIR, "code.light.80.ansi"), renderDoc(src, 80, { baseDir: EXAMPLES, files: imageFiles }).lines.join("\n") + "\n");
  } finally {
    setTheme("dark");
    chalk.level = level;
  }
});
