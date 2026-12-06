import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pack, writePackages } from "./npm-pack.ts";

const ROOT = join(import.meta.dir, "..");
const REGISTRY = "https://registry.npmjs.org";

// A person approves each staged platform package on npmjs.com, and the 0.1.0 tarballs then answered 404 for up to
// five minutes after their version was in the registry's metadata. The wait covers both.
const SERVED_PAUSE_MS = 15_000;
const SERVED_TRIES = 120;

export type OnRegistry = "absent" | "other-versions" | "this-version";
export type Package = { name: string; tarball: string };
export type Step = Package & { action: "stage" | "skip" | "by-hand" };

// Trusted publishing is set up on npmjs.com per package, and only once the package exists.
const ACTION = { absent: "by-hand", "other-versions": "stage", "this-version": "skip" } as const;

/** `packages` is in publish order: the platform packages, then the wrapper that depends on them. */
export function plan(packages: Package[], onRegistry: (name: string) => OnRegistry): Step[] {
  const steps = packages.map((p): Step => ({ ...p, action: ACTION[onRegistry(p.name)] }));
  const wrapper = steps[steps.length - 1];
  if (wrapper?.action === "stage" && steps.some((s) => s.action === "by-hand")) wrapper.action = "by-hand";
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
    if (i + 1 >= tries)
      throw new Error(`npm does not serve the tarball of ${missing.join(", ")} yet. Approve each one that is staged, then run the failed job again.`);
    await pause();
  }
}

export const APPROVE = "in the Staged Packages tab of your account settings on npmjs.com, or with `npm stage approve`";

/** npm refuses a version that is staged and waits for approval, which is where a run that is run again finds it. */
export function staged(exitCode: number, output: string): "staged" | "already-staged" | undefined {
  if (exitCode === 0) return "staged";
  return /\bE409\b|Cannot stage previously published version/.test(output) ? "already-staged" : undefined;
}

export function report(steps: Step[], version: string): string[] {
  return steps.map((s) => {
    if (s.action === "stage") return `stage ${s.name}@${version}`;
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
  if (args.includes("--dry-run")) process.exit(0);
  const platforms = steps.slice(0, -1).map((p) => p.name);
  for (const s of steps.filter((s) => s.action === "stage")) {
    if (s === steps.at(-1)) {
      console.log(`waiting until npm serves ${platforms.join(", ")}`);
      await waitUntilServed(
        platforms,
        (name) => served(name, version),
        SERVED_TRIES,
        () => Bun.sleep(SERVED_PAUSE_MS),
      );
    }
    const r = Bun.spawnSync(["npm", "stage", "publish", s.tarball, ...npmFlags], { stdout: "inherit", stderr: "pipe" });
    const stderr = r.stderr.toString();
    process.stderr.write(stderr);
    if (!staged(r.exitCode ?? 1, stderr)) process.exit(r.exitCode || 1);
    console.log(`::notice title=Approve ${s.name}@${version}::${s.name}@${version} is staged. Approve it ${APPROVE}.`);
  }
}
