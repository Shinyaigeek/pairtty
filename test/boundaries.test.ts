import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = join(import.meta.dir, "..");
const ALLOWED_INTERNAL: Record<string, string[]> = {
  store: [],
  ui: ["@pairtty/store"],
  viewer: ["@pairtty/store", "@pairtty/ui"],
  cli: ["@pairtty/store", "@pairtty/ui", "@pairtty/viewer"],
  e2e: [],
  conformance: ["@pairtty/ui", "@pairtty/viewer"],
};
// The binary embeds the generated notices, which live at the repository root next to LICENSE.
const ROOT_FILES: Record<string, string[]> = { cli: ["THIRD_PARTY_LICENSES.md"] };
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
          const target = resolve(dirname(file), spec);
          const inside = relative(join(ROOT, "packages", pkg), target);
          if (inside.startsWith("..") && !ROOT_FILES[pkg]?.includes(relative(ROOT, target))) violations.push(`${where}: ${spec} leaves the package`);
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

const ROLES = ["model", "repository", "view", "usecase", "command"] as const;
type Role = (typeof ROLES)[number];
const MAY_IMPORT: Record<Role, readonly Role[]> = {
  model: ["model"],
  repository: ["model", "repository"],
  view: ["model", "view"],
  usecase: ["model", "repository", "view", "usecase"],
  command: ROLES,
};
const TOUCHES_THE_WORLD: readonly Role[] = ["repository", "command"];
const ROLE_PACKAGES = ["store", "ui", "viewer", "cli", "conformance"];
// A bundler shim stands in for another package under the file name tsconfig.json gives it, so it carries no role.
const shims = () =>
  Object.values(JSON.parse(readFileSync(join(ROOT, "tsconfig.json"), "utf8")).compilerOptions.paths as Record<string, string[]>)
    .flat()
    .filter((p) => p.startsWith("./packages/"))
    .map((p) => p.slice(2));

test("every source file is named after one role, except the bundler shims tsconfig.json points at", () => {
  expect(shims().sort()).toEqual(["packages/ui/src/ink/devtools-stub.ts", "packages/ui/src/ink/native.tsx", "packages/ui/src/ink/string-width.ts"]);
  const named = new RegExp(`^[^.]+\\.(${ROLES.join("|")})\\.tsx?$`);
  const unnamed = ROLE_PACKAGES.flatMap((pkg) => [...new Bun.Glob(`packages/${pkg}/src/**/*`).scanSync(ROOT)])
    .filter((f) => !shims().includes(f) && !named.test(f.split("/").at(-1)!))
    .sort();
  expect(unnamed).toEqual([]);
});

test("oxlint reports each import against the role direction, and each use of the world outside a repository or a command", () => {
  const dir = mkdtempSync(join(tmpdir(), "pairtty-roles-"));
  try {
    const src = join(dir, "packages/fixture/src");
    mkdirSync(src, { recursive: true });
    copyFileSync(join(ROOT, ".oxlintrc.json"), join(dir, ".oxlintrc.json"));
    const expected: string[] = [];
    const write = (name: string, source: string, rules: string[]) => {
      writeFileSync(join(src, name), source);
      expected.push(...rules.map((rule) => `${name} ${rule}`));
    };
    for (const from of ROLES) {
      for (const to of ROLES)
        write(`${from}-imports-${to}.${from}.ts`, `import "./other.${to}.ts";\n`, MAY_IMPORT[from].includes(to) ? [] : ["eslint(no-restricted-imports)"]);
      const pure = !TOUCHES_THE_WORLD.includes(from);
      write(`${from}-reads-a-file.${from}.ts`, `import "node:fs";\n`, pure ? ["eslint(no-restricted-imports)"] : []);
      write(`${from}-reads-the-process.${from}.ts`, `export const cwd = process.cwd();\n`, pure ? ["eslint(no-restricted-globals)"] : []);
      write(`${from}-calls-bun.${from}.ts`, `export const bun = Bun.version;\n`, pure ? ["eslint(no-restricted-globals)"] : []);
    }
    write("subpath.model.ts", `import "@pairtty/store/doc/doc.repository";\n`, ["eslint(no-restricted-imports)"]);
    write("type-only.model.ts", `import type { Doc } from "./other.repository.ts";\nexport type D = Doc;\n`, ["eslint(no-restricted-imports)"]);
    write("dynamic.model.ts", `export const later = () => import("./other.repository.ts");\n`, ["eslint(no-restricted-imports)"]);
    write("component.view.tsx", `import "./other.usecase.ts";\n`, ["eslint(no-restricted-imports)"]);

    const run = Bun.spawnSync([join(ROOT, "node_modules/.bin/oxlint"), "-c", ".oxlintrc.json", "--format", "json", "."], { cwd: dir });
    const { diagnostics } = JSON.parse(run.stdout.toString()) as { diagnostics: { filename: string; code: string; message: string; help: string }[] };
    expect(diagnostics.map((d) => `${d.filename.split("/").at(-1)} ${d.code}`).sort()).toEqual(expected.sort());
    const fix = (d: { code: string; message: string; help: string }) => (d.code === "eslint(no-restricted-globals)" ? d.message : d.help);
    expect(diagnostics.filter((d) => !/\b(Move|Take|Read|Call) /.test(fix(d))).map(fix)).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
