// React's production build needs both the define (which copy of React loads) and production JSX
// (jsx() instead of jsxDEV(), which production React does not export). `bun build --compile` alone bundles the development build.
const at = (p: string) => new URL(`../${p}`, import.meta.url).pathname;

export const CLI_ENTRY = "packages/cli/src/cli.command.ts";

export const bundleOptions = (entry: string) =>
  ({
    entrypoints: [at(entry)],
    minify: true,
    format: "esm",
    target: "bun",
    define: { "process.env.NODE_ENV": '"production"' },
    jsx: { development: false },
  }) satisfies Bun.BuildConfig;

if (import.meta.main) {
  const [entry = CLI_ENTRY, outfile = "dist/pairtty"] = process.argv.slice(2);
  const r = await Bun.build({ ...bundleOptions(entry), compile: { outfile: at(outfile) }, bytecode: true });
  if (!r.success) {
    console.error(r.logs.join("\n"));
    process.exit(1);
  }
  console.log(`built ${r.outputs.map((o) => o.path).join(", ")}`);
}
