// Single-binary build. React's production build needs both the define (which copy of React loads)
// and production JSX (jsx() instead of jsxDEV(), which production React does not export).
// `bun build --compile` alone bundles React's development build and runs it.
// Usage: bun scripts/build.ts [entry outfile]   (default packages/cli/src/cli.ts -> dist/pairtty)
const [entry = "packages/cli/src/cli.ts", outfile = "dist/pairtty"] = process.argv.slice(2);
const at = (p: string) => new URL(`../${p}`, import.meta.url).pathname;
const r = await Bun.build({
  entrypoints: [at(entry)],
  compile: { outfile: at(outfile) },
  minify: true,
  bytecode: true,
  format: "esm",
  target: "bun",
  define: { "process.env.NODE_ENV": '"production"' },
  jsx: { development: false },
});
if (!r.success) {
  console.error(r.logs.join("\n"));
  process.exit(1);
}
console.log(`built ${r.outputs.map((o) => o.path).join(", ")}`);
