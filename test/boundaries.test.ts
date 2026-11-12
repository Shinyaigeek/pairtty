import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = join(import.meta.dir, "..");
const ALLOWED_INTERNAL: Record<string, string[]> = {
  store: [],
  ui: ["@pairtty/store"],
  viewer: ["@pairtty/store", "@pairtty/ui"],
  cli: ["@pairtty/store", "@pairtty/ui", "@pairtty/viewer"],
  e2e: [],
};
const SPECIFIER = /(?:^|\s)(?:import|export)\s[^"']*?from\s+["']([^"']+)["']|(?:import|require)\(\s*["']([^"']+)["']\s*\)|^\s*import\s+["']([^"']+)["']/gm;

const packageNames = Object.keys(ALLOWED_INTERNAL);
const sources = (pkg: string) =>
  [...new Bun.Glob("**/*.{ts,tsx}").scanSync(join(ROOT, "packages", pkg))]
    .filter((f) => !f.includes("node_modules"))
    .map((f) => join(ROOT, "packages", pkg, f));
const transpiler = new Bun.Transpiler({ loader: "tsx" });
// The parser sees every runtime form; it erases type-only imports, which the regex still catches.
const specifiers = (source: string) =>
  [...source.matchAll(SPECIFIER)].map((m) => (m[1] ?? m[2] ?? m[3])!).concat(transpiler.scanImports(source.replace(/^#!.*/, "")).map((i) => i.path));
const imports = (file: string) => specifiers(readFileSync(file, "utf8"));
const bareName = (spec: string) =>
  spec
    .split("/")
    .slice(0, spec.startsWith("@") ? 2 : 1)
    .join("/");

test("the checker sees every import form", () => {
  const source = `import a from "a";\nimport type { B } from "b";\nimport {\n  c,\n} from "c";\nimport "d";\nexport { e } from "e";\nawait import("f");\nrequire("g");\nconst h = 1; import "h";\nimport"i";\n`;
  expect([...new Set(specifiers(source))].sort()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
});

test("the workspace has exactly the packages this test knows about", () => {
  const found = [...new Bun.Glob("*/package.json").scanSync(join(ROOT, "packages"))].map((f) => f.split("/")[0]).sort();
  expect(found).toEqual([...packageNames].sort());
});

for (const pkg of packageNames) {
  test(`${pkg} imports only upstream packages and dependencies it declares`, () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "packages", pkg, "package.json"), "utf8"));
    const declared = new Set(Object.keys(manifest.dependencies ?? {}));
    const violations: string[] = [];
    for (const file of sources(pkg)) {
      const where = relative(ROOT, file);
      for (const spec of imports(file)) {
        if (spec.startsWith(".")) {
          const inside = relative(join(ROOT, "packages", pkg), resolve(dirname(file), spec));
          if (inside.startsWith("..")) violations.push(`${where}: ${spec} leaves the package`);
        } else if (!spec.startsWith("node:") && !spec.startsWith("bun:") && spec !== "bun") {
          const name = bareName(spec);
          if (name.startsWith("@pairtty/") && !ALLOWED_INTERNAL[pkg]!.includes(name))
            violations.push(`${where}: ${spec} goes against the dependency direction`);
          if (!declared.has(name)) violations.push(`${where}: ${name} is not in package.json`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
}
