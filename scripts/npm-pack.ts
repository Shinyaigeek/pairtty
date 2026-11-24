// The npm packages, built from the release binaries in a directory: one platform package per binary found there,
// and the `pairtty` wrapper whose bin (packages/npm/launcher.js) runs the one npm installed for the machine.
// Usage: bun scripts/npm-pack.ts <assets dir> [out dir]   (default out: <assets dir>/npm; writes <out>/*.tgz)
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assetName } from "../packages/cli/src/update.ts";

const ROOT = join(import.meta.dir, "..");
const REPOSITORY = "github:Shinyaigeek/pairtty";
const HOMEPAGE = "https://shinyaigeek.github.io/pairtty/";

export const TARGETS = [
  { os: "linux", arch: "x64" },
  { os: "linux", arch: "arm64" },
  { os: "darwin", arch: "x64" },
  { os: "darwin", arch: "arm64" },
] as const;
export type Target = (typeof TARGETS)[number];

export const platformPackageName = (t: Target) => assetName(t.os, t.arch)!;

export function platformManifest(t: Target, version: string) {
  return {
    name: platformPackageName(t),
    version,
    description: `The pairtty binary for ${t.os} ${t.arch}. Install the package \`pairtty\` instead; it depends on this one.`,
    license: "MIT",
    repository: REPOSITORY,
    homepage: HOMEPAGE,
    os: [t.os],
    cpu: [t.arch],
    files: ["bin"],
  };
}

export function wrapperManifest(version: string) {
  const cli = JSON.parse(readFileSync(join(ROOT, "packages/cli/package.json"), "utf8")) as { description: string };
  return {
    name: "pairtty",
    version,
    description: cli.description,
    license: "MIT",
    repository: REPOSITORY,
    homepage: HOMEPAGE,
    keywords: ["terminal", "tui", "mcp", "claude-code", "generative-ui", "openui"],
    bin: { pairtty: "bin/pairtty.js" },
    engines: { node: ">=18" },
    optionalDependencies: Object.fromEntries(TARGETS.map((t) => [platformPackageName(t), version])),
    files: ["bin"],
  };
}

const WRAPPER_README = `# pairtty

A screen you and your coding agent share in the terminal. This package installs the pairtty binary for your OS and CPU through one of its optional dependencies and runs it.

    npm install -g pairtty
    pairtty view

Documentation: ${HOMEPAGE}
`;

/** Writes the package directories under `out` and returns them: every platform package whose binary is in `assets`, and the wrapper. */
export function writePackages(assets: string, out: string, version: string): string[] {
  const dirs: string[] = [];
  for (const t of TARGETS) {
    const bin = join(assets, platformPackageName(t));
    if (!existsSync(bin)) continue;
    const dir = join(out, platformPackageName(t));
    mkdirSync(join(dir, "bin"), { recursive: true });
    copyFileSync(bin, join(dir, "bin", "pairtty"));
    chmodSync(join(dir, "bin", "pairtty"), 0o755);
    writeFileSync(join(dir, "package.json"), JSON.stringify(platformManifest(t, version), null, 2) + "\n");
    dirs.push(dir);
  }
  const wrapper = join(out, "pairtty");
  mkdirSync(join(wrapper, "bin"), { recursive: true });
  copyFileSync(join(ROOT, "packages/npm/launcher.js"), join(wrapper, "bin", "pairtty.js"));
  chmodSync(join(wrapper, "bin", "pairtty.js"), 0o755);
  copyFileSync(join(ROOT, "LICENSE"), join(wrapper, "LICENSE"));
  writeFileSync(join(wrapper, "README.md"), WRAPPER_README);
  writeFileSync(join(wrapper, "package.json"), JSON.stringify(wrapperManifest(version), null, 2) + "\n");
  dirs.push(wrapper);
  return dirs;
}

/** `npm pack` for each directory, into `out`. Returns the tarball paths, platform packages first and the wrapper last, the order to publish them in. */
export function pack(dirs: string[], out: string): string[] {
  return dirs.map((dir) => {
    const r = Bun.spawnSync(["npm", "pack", "--silent", "--pack-destination", out, dir], { stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error(`npm pack ${dir} failed: ${r.stderr.toString()}`);
    return join(out, r.stdout.toString().trim());
  });
}

if (import.meta.main) {
  const [assets, out = join(assets ?? ".", "npm")] = process.argv.slice(2);
  if (!assets) {
    console.error("usage: bun scripts/npm-pack.ts <assets dir> [out dir]");
    process.exit(2);
  }
  const { version } = JSON.parse(readFileSync(join(ROOT, "packages/cli/package.json"), "utf8")) as { version: string };
  const tarballs = pack(writePackages(assets, out, version), out);
  if (tarballs.length === 1) console.error(`warning: no release binary found in ${assets}; only the wrapper was packed`);
  console.log(tarballs.join("\n"));
}
