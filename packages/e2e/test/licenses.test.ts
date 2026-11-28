import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, useSandbox } from "../src/harness.ts";

const box = useSandbox();

test("licenses prints THIRD_PARTY_LICENSES.md, with pairtty's license, the Bun section and each bundled package", () => {
  const r = box.current.cli(["licenses"]);
  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(r.out).toBe(readFileSync(join(ROOT, "THIRD_PARTY_LICENSES.md"), "utf8"));
  expect(r.out).toContain("Copyright (c) 2026 Shinyaigeek");
  expect(r.out).toMatch(/^## Bun \d+\.\d+\.\d+$/m);
  for (const pkg of ["ink", "react", "yoga-layout", "zod"]) expect(r.out).toMatch(new RegExp(`^### ${pkg} \\d`, "m"));
});

test("the usage names the licenses command", () => {
  expect(box.current.cli(["help"]).out).toContain("pairtty licenses");
});
