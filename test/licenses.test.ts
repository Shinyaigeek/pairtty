import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bundledPackages, NOTICES_FILE, renderNotices } from "../scripts/licenses.ts";

test("THIRD_PARTY_LICENSES.md matches what the binary bundles", async () => {
  const fresh = await renderNotices();
  const committed = readFileSync(NOTICES_FILE, "utf8");
  if (fresh !== committed) {
    const [a, b] = [fresh.split("\n"), committed.split("\n")];
    let line = 0;
    while (a[line] === b[line]) line++;
    throw new Error(`THIRD_PARTY_LICENSES.md is stale from line ${line + 1}. Run \`bun run licenses\` and commit the result.`);
  }
});

test("the bundled packages are the runtime dependencies, never a devDependency", async () => {
  const names = new Set((await bundledPackages()).map((p) => p.name));
  for (const direct of ["react", "ink", "zod", "chalk", "@openuidev/lang-core", "@openuidev/react-lang", "yoga-layout"]) expect(names).toContain(direct);
  const dev = Object.keys(JSON.parse(readFileSync(join(import.meta.dir, "../package.json"), "utf8")).devDependencies);
  expect(dev.filter((d) => names.has(d))).toEqual([]);
});
