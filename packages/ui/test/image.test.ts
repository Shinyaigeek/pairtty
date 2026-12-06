import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageFiles } from "../src/image.repository.ts";
import { ROOT } from "./helpers.ts";

const dir = mkdtempSync(join(tmpdir(), "pairtty-image-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("pngSize reads the size of a PNG and gives null for a file that is not one", () => {
  expect(imageFiles.pngSize(join(ROOT, "examples/assets/pairtty.png"))).toEqual([expect.any(Number), expect.any(Number)]);
  writeFileSync(join(dir, "fake.png"), "this is not a png");
  expect(imageFiles.pngSize(join(dir, "fake.png"))).toBeNull();
});

test.failing("pngSize gives null for a directory", () => {
  expect(imageFiles.pngSize(dir)).toBeNull();
});

test.skipIf(process.getuid?.() === 0).failing("pngSize gives null for a file it may not read", () => {
  const locked = join(dir, "locked.png");
  writeFileSync(locked, "");
  chmodSync(locked, 0o000);
  expect(imageFiles.pngSize(locked)).toBeNull();
});
