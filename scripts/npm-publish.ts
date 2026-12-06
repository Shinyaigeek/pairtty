import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pack, writePackages } from "./npm-pack.ts";

const ROOT = join(import.meta.dir, "..");
const REGISTRY = "https://registry.npmjs.org";

// The 0.1.0 platform tarballs answered 404 for up to five minutes after their version was in the registry's metadata.
const SERVED_PAUSE_MS = 15_000;
const SERVED_TRIES = 80;

export type OnRegistry = "absent" | "other-versions" | "this-version";
export type Package = { name: string; tarball: string };
export type Step = Package & { action: "publish" | "skip" | "by-hand" };

// Trusted publishing is set up on npmjs.com per package, and only once the package exists.
const ACTION = { absent: "by-hand", "other-versions": "publish", "this-version": "skip" } as const;

/** `packages` is in publish order: the platform packages, then the wrapper that depends on them. */
export function plan(packages: Package[], onRegistry: (name: string) => OnRegistry): Step[] {
  const steps = packages.map((p): Step => ({ ...p, action: ACTION[onRegistry(p.name)] }));
  const wrapper = steps[steps.length - 1];
  if (wrapper?.action === "publish" && steps.some((s) => s.action === "by-hand")) wrapper.action = "by-hand";
  return steps;
}

export async function lookup(name: string, version: string, registry = REGISTRY): Promise<OnRegistry> {
  const r = await fetch(`${registry}/${name}`, { headers: { accept: "application/vnd.npm.install-v1+json" } });
  if (r.status === 404) return "absent";
  if (!r.ok) throw new Error(`${registry}/${name} answered ${r.status}`);
  const { versions } = (await r.json()) as { versions?: Record<string, unknown> };
  return versions && Object.hasOwn(versions, version) ? "this-version" : "other-versions";
}

export async function served(name: string, version: string, registry = REGISTRY): Promise<boolean> {
  const r = await fetch(`${registry}/${name}/-/${name}-${version}.tgz`, { method: "HEAD" });
  if (r.ok) return true;
  if (r.status === 404) return false;
  throw new Error(`${registry}/${name}/-/${name}-${version}.tgz answered ${r.status}`);
}

/** Resolves once `isServed` holds for every name, and throws the names still missing after `tries` rounds. */
export async function waitUntilServed(
  names: string[],
  isServed: (name: string) => Promise<boolean>,
  tries: number,
  pause: () => Promise<unknown>,
): Promise<void> {
  let missing = names;
  for (let i = 0; ; i++) {
    const answers = await Promise.all(missing.map(isServed));
    missing = missing.filter((_, j) => !answers[j]);
    if (missing.length === 0) return;
    if (i + 1 >= tries) throw new Error(`npm does not serve the tarball of ${missing.join(", ")} yet. Run the failed job again later.`);
    await pause();
  }
}

export function report(steps: Step[], version: string): string[] {
  return steps.map((s) => {
    if (s.action === "publish") return `publish ${s.name}@${version}`;
    if (s.action === "skip") return `::notice::${s.name}@${version} is already on npm, skipped`;
    return `::warning title=Publish ${s.name} by hand::${s.name}@${version} was not published. Run \`npm publish ${s.tarball.split("/").pop()} --access public\` on the tarball attached to the GitHub Release, platform packages before \`pairtty\`, then set the package's trusted publisher on npmjs.com.`;
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const split = args.indexOf("--");
  const [assets, out = join(assets ?? ".", "npm")] = (split < 0 ? args : args.slice(0, split)).filter((a) => a !== "--dry-run");
  const npmFlags = split < 0 ? [] : args.slice(split + 1);
  if (!assets) {
    console.error("usage: bun scripts/npm-publish.ts <assets dir> [out dir] [--dry-run] [-- <npm publish flags>]");
    process.exit(2);
  }
  const { version } = JSON.parse(readFileSync(join(ROOT, "packages/cli/package.json"), "utf8")) as { version: string };
  const dirs = writePackages(assets, out, version);
  const tarballs = pack(dirs, out);
  const packages = dirs.map((dir, i) => ({
    name: (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name: string }).name,
    tarball: tarballs[i]!,
  }));
  const state = new Map(await Promise.all(packages.map(async (p) => [p.name, await lookup(p.name, version)] as const)));
  const steps = plan(packages, (name) => state.get(name)!);
  report(steps, version).forEach((line) => console.log(line));
  if (!args.includes("--dry-run"))
    for (const s of steps.filter((s) => s.action === "publish")) {
      if (s === steps.at(-1))
        await waitUntilServed(
          steps.slice(0, -1).map((p) => p.name),
          (name) => served(name, version),
          SERVED_TRIES,
          () => Bun.sleep(SERVED_PAUSE_MS),
        );
      const r = Bun.spawnSync(["npm", "publish", s.tarball, ...npmFlags], { stdout: "inherit", stderr: "inherit" });
      if (r.exitCode !== 0) process.exit(r.exitCode ?? 1);
    }
}
