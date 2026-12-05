import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundledPackages, NOTICES_FILE, readPackage, renderNotices } from "../scripts/licenses.ts";

const slug = (s: string) => s.replace(/[^\w]+/g, "_");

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

describe("reading a bundled package", () => {
  const dir = mkdtempSync(join(tmpdir(), "pairtty-licenses-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const pkg = (name: string, manifest: object, files: Record<string, string> = {}) => {
    const at = join(dir, name);
    mkdirSync(at, { recursive: true });
    writeFileSync(join(at, "package.json"), JSON.stringify({ name, version: "1.0.0", license: "MIT", ...manifest }));
    for (const [f, text] of Object.entries(files)) writeFileSync(join(at, f), text);
    return at;
  };

  test("license and notice files are found by name, any case, with line endings made LF", () => {
    const p = readPackage(pkg("files", {}, { "LICENSE-MIT": "mit\r\ntext\n", "copying.txt": "gpl", NOTICE: "note", "README.md": "no" }));
    expect(p.licenses).toEqual([
      { file: "LICENSE-MIT", text: "mit\ntext" },
      { file: "copying.txt", text: "gpl" },
    ]);
    expect(p.notices).toEqual([{ file: "NOTICE", text: "note" }]);
  });

  test.each([
    ["git+https://github.com/o/r.git", "https://github.com/o/r"],
    ["git@github.com:o/r.git", "https://github.com/o/r"],
    ["git://github.com/o/r.git", "https://github.com/o/r"],
    ["ssh://git@github.com/o/r", "https://github.com/o/r"],
    ["github:o/r", "https://github.com/o/r"],
    ["o/r", "https://github.com/o/r"],
    ["https://gitlab.com/o/r", "https://gitlab.com/o/r"],
  ])("the repository %s is linked as %s", (repository, url) => {
    expect(readPackage(pkg(`repo-${slug(repository)}`, { repository }, { LICENSE: "x" })).repository).toBe(url);
    expect(readPackage(pkg(`repo-obj-${slug(repository)}`, { repository: { type: "git", url: repository } }, { LICENSE: "x" })).repository).toBe(url);
  });

  test("a package with no repository field has none", () => {
    expect(readPackage(pkg("norepo", {}, { LICENSE: "x" })).repository).toBeNull();
  });

  test("a package with no SPDX license field fails, naming the package", () => {
    expect(() => readPackage(pkg("nospdx", { license: undefined }, { LICENSE: "x" }))).toThrow("nospdx@1.0.0 has no SPDX license field");
  });

  test("a package that ships no license file fails and says how to add one", () => {
    expect(() => readPackage(pkg("nofile", {}))).toThrow("nofile@1.0.0 (" + join(dir, "nofile") + ") is bundled into the binary but ships no LICENSE file");
  });

  test("a package listed in UPSTREAM_LICENSES takes the text copied from upstream", () => {
    const p = readPackage(pkg("yoga-layout", { version: "3.2.1" }));
    expect(p.licenses).toHaveLength(1);
    expect(p.licenses[0]!.file).toBe("LICENSE from https://github.com/facebook/yoga/blob/v3.2.1/LICENSE");
    expect(p.licenses[0]!.text).toContain("MIT License");
  });
});

test("a release built with another Bun stops the notices until the Bun section is reread", async () => {
  await expect(renderNotices("9.9.9")).rejects.toThrow("release.yml builds with Bun 9.9.9, but the Bun section was written from Bun 1.4.5");
});
