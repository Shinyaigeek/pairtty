// Where `show` and the viewer's first frame spend their time, in-process, for one cold run.
// Usage, from the repo root: bun scripts/breakdown.ts, or compiled like dist/pairtty:
//   bun scripts/build.ts scripts/breakdown.ts dist/breakdown && dist/breakdown
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const src = readFileSync(join(ROOT, "examples/structured.oui"), "utf8");
const t: [string, number][] = [];
let last = performance.now();
const rss = () => (process.memoryUsage().rss / 1048576).toFixed(0).padStart(4) + " MB";
const mark = (label: string) => {
  const now = performance.now();
  t.push([`${rss()}  ${label}`, now - last]);
  last = now;
};
await import("zod");
mark("import zod");
await import("@openuidev/lang-core");
mark("import @openuidev/lang-core");
await import("react");
mark("import react");
await import("ink");
mark("import ink (yoga wasm, chalk, ...)");
await import("@openuidev/react-lang");
mark("import @openuidev/react-lang");
await import("../packages/ui/src/registry.tsx");
mark("import pairtty components + createLibrary");
const { check } = await import("../packages/ui/src/lang.ts");
mark("import lang.ts");
check(src, { baseDir: join(ROOT, "examples") });
mark("check(): build parser from JSON schema, parse, zod, checks (first)");
check(src, { baseDir: join(ROOT, "examples") });
mark("check() again (warm)");
const { renderDoc } = await import("../packages/ui/src/render.tsx");
mark("import render.tsx");
renderDoc(src, 117, { baseDir: join(ROOT, "examples") });
mark("renderDoc() at 117 cols (first: Renderer parse + React + Yoga, cold JIT)");
renderDoc(src, 117, { baseDir: join(ROOT, "examples") });
mark("renderDoc() again (warm)");
for (const [label, ms] of t) console.log(`${ms.toFixed(1).padStart(7)} ms  ${label}`);
console.log(`${performance.now().toFixed(1).padStart(7)} ms  since process start`);
