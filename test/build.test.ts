import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { compile } from "../scripts/build.ts";

const ROOT = join(import.meta.dir, "..");
mkdirSync(join(ROOT, "dist"), { recursive: true });
const dir = mkdtempSync(join(ROOT, "dist", "build-test-"));
const at = (f: string) => relative(ROOT, join(dir, f));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("the compiled binary runs production React with production JSX", async () => {
  writeFileSync(
    join(dir, "entry.tsx"),
    `import { renderToString, Text } from "ink";\nconsole.log(process.env.NODE_ENV, renderToString(<Text>drawn</Text>));\n`,
  );
  const [bin] = await compile(at("entry.tsx"), at("app"));
  expect(bin).toBe(join(dir, "app"));
  const run = Bun.spawnSync([bin!], { stdout: "pipe", stderr: "pipe" });
  expect(run.stderr.toString()).toBe("");
  expect(run.stdout.toString()).toBe("production drawn\n");
}, 60_000);

test("a source that does not parse fails the build and names the problem", async () => {
  writeFileSync(join(dir, "bad.ts"), "export const x = (;\n");
  const err = await compile(at("bad.ts"), at("bad")).catch((e: AggregateError) => e);
  expect(err).toBeInstanceOf(AggregateError);
  expect(String((err as AggregateError).errors[0])).toContain("Unexpected ;");
});
