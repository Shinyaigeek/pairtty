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

export async function compile(entry = CLI_ENTRY, outfile = "dist/pairtty"): Promise<string[]> {
  const r = await Bun.build({ ...bundleOptions(entry), compile: { outfile: at(outfile) }, bytecode: true });
  return r.outputs.map((o) => o.path);
}

if (import.meta.main) {
  const [entry, outfile] = process.argv.slice(2);
  console.log(`built ${(await compile(entry, outfile)).join(", ")}`);
}
