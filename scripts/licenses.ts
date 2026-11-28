import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { bundleOptions, CLI_ENTRY } from "./build.ts";

const ROOT = join(import.meta.dir, "..");
export const NOTICES_FILE = join(ROOT, "THIRD_PARTY_LICENSES.md");

// Packages whose npm tarball has no license file. The text is copied from the upstream tag, and keyed by version,
// so a bump fails here until someone copies the text for the new version.
const UPSTREAM_LICENSES: Record<string, string> = {
  "yoga-layout@3.2.1": "https://github.com/facebook/yoga/blob/v3.2.1/LICENSE",
};

// Written from Bun's LICENSE.md at this release. When release.yml builds with another Bun, generation stops
// until the section is reread against that release's LICENSE.md.
const BUN_SECTION_VERSION = "1.4.5";
const bunSection = (v: string) => `## Bun ${v}

The binary is the Bun ${v} runtime with pairtty's bundled JavaScript inside it, made by \`bun build --compile\`. Bun describes its license and the code it links in [LICENSE.md](https://github.com/oven-sh/bun/blob/bun-v${v}/LICENSE.md). It says:

- Bun itself is MIT-licensed.
- Bun statically links JavaScriptCore and WebKit, which are LGPL-2 licensed. WebCore files from WebKit are also LGPL-2. Bun quotes this condition of the LGPL-2:

  > (1) If you statically link against an LGPL’d library, you must also provide your application in an object (not necessarily source) format, so that a user has the opportunity to modify the library and relink the application.

- The patched WebKit that Bun uses is at <https://github.com/oven-sh/webkit>, and LICENSE.md gives the steps to build Bun again with a changed copy.
- Bun statically links more libraries, among them BoringSSL, zlib-ng, zstd, mimalloc, simdutf, ICU and tinycc (LGPL v2.1). LICENSE.md names each one with its license, and also lists the polyfill packages embedded in Bun and the projects Bun ports code from.

To run pairtty on a changed Bun, take pairtty's source from <https://github.com/Shinyaigeek/pairtty> (MIT), run \`bun install\` and \`bun run build\` with that Bun. The build compiles the same bundle onto the Bun that runs it.
`;

type Text = { file: string; text: string };
type Bundled = { name: string; version: string; license: string; repository: string | null; licenses: Text[]; notices: Text[] };

export async function bundledPackageDirs(): Promise<string[]> {
  const r = await Bun.build({ ...bundleOptions(CLI_ENTRY), metafile: true });
  if (!r.success || !r.metafile) throw new Error(`bundling ${CLI_ENTRY} failed:\n${r.logs.join("\n")}`);
  const dirs = new Set<string>();
  for (const input of Object.keys(r.metafile.inputs)) {
    const at = input.lastIndexOf("node_modules/");
    if (at < 0) continue;
    const start = at + "node_modules/".length;
    const parts = input.slice(start).split("/");
    dirs.add(resolve(input.slice(0, start) + parts.slice(0, parts[0]!.startsWith("@") ? 2 : 1).join("/")));
  }
  return [...dirs];
}

function repositoryUrl(repository: unknown): string | null {
  const raw = typeof repository === "string" ? repository : (repository as { url?: string } | undefined)?.url;
  if (!raw) return null;
  const url = raw
    .replace(/^git\+/, "")
    .replace(/\.git$/, "")
    .replace(/^git@github\.com:/, "https://github.com/")
    .replace(/^(git|ssh):\/\/(git@)?/, "https://")
    .replace(/^github:/, "https://github.com/");
  return /^[\w.-]+\/[\w.-]+$/.test(url) ? `https://github.com/${url}` : url;
}

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n?/g, "\n").trimEnd();
const filesLike = (dir: string, stem: RegExp) =>
  readdirSync(dir)
    .filter((f) => stem.test(f))
    .sort()
    .map((file) => ({ file, text: read(join(dir, file)) }));

function readPackage(dir: string): Bundled {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const id = `${pkg.name}@${pkg.version}`;
  if (typeof pkg.license !== "string") throw new Error(`${id} has no SPDX license field in ${dir}/package.json`);
  let licenses = filesLike(dir, /^(licen[cs]e|copying)([.-].*)?$/i);
  if (!licenses.length && UPSTREAM_LICENSES[id])
    licenses = [{ file: `LICENSE from ${UPSTREAM_LICENSES[id]}`, text: read(join(import.meta.dir, "licenses", id)) }];
  if (!licenses.length)
    throw new Error(
      `${id} (${dir}) is bundled into the binary but ships no LICENSE file. Copy its license text from the upstream tag to scripts/licenses/${id} and add it to UPSTREAM_LICENSES.`,
    );
  return {
    name: pkg.name,
    version: pkg.version,
    license: pkg.license,
    repository: repositoryUrl(pkg.repository),
    licenses,
    notices: filesLike(dir, /^notice([.-].*)?$/i),
  };
}

function fence(t: Text): string {
  if (t.text.includes("```")) throw new Error(`${t.file} contains a code fence`);
  return "```text\n" + t.text + "\n```";
}

export async function bundledPackages(): Promise<Bundled[]> {
  const byId = new Map((await bundledPackageDirs()).map(readPackage).map((p) => [`${p.name}@${p.version}`, p]));
  return [...byId.values()].sort((a, b) => (a.name === b.name ? Bun.semver.order(a.version, b.version) : a.name < b.name ? -1 : 1));
}

export function releaseBunVersion(): string {
  const pins = [...readFileSync(join(ROOT, ".github/workflows/release.yml"), "utf8").matchAll(/bun-version: (\S+)/g)].map((m) => m[1]!);
  const unique = [...new Set(pins)];
  if (unique.length !== 1) throw new Error(`release.yml should pin one Bun release, found ${unique.join(", ") || "none"}`);
  return unique[0]!;
}

export async function renderNotices(): Promise<string> {
  const bun = releaseBunVersion();
  if (bun !== BUN_SECTION_VERSION)
    throw new Error(
      `release.yml builds with Bun ${bun}, but the Bun section was written from Bun ${BUN_SECTION_VERSION}. Read https://github.com/oven-sh/bun/blob/bun-v${bun}/LICENSE.md, update the section in scripts/licenses.ts and BUN_SECTION_VERSION.`,
    );
  const pkgs = await bundledPackages();
  const out = [
    "# Licenses in the pairtty binary",
    "",
    "The pairtty binary contains pairtty, the Bun runtime and the npm packages listed here. `pairtty licenses` prints this file.",
    "",
    "This file is generated by `bun run licenses` from what `bun build` bundles into the binary. Do not edit it by hand.",
    "",
    "## pairtty",
    "",
    "LICENSE:",
    "",
    fence({ file: "LICENSE", text: read(join(ROOT, "LICENSE")) }),
    "",
    bunSection(bun),
    "## npm packages",
    "",
    "| Package | Version | License |",
    "| --- | --- | --- |",
    ...pkgs.map((p) => `| ${p.name} | ${p.version} | ${p.license} |`),
  ];
  for (const p of pkgs) {
    out.push("", `### ${p.name} ${p.version}`, "", `License: ${p.license}`, "", `Repository: ${p.repository ?? "not given in package.json"}`);
    for (const t of [...p.licenses, ...p.notices]) out.push("", `${t.file}:`, "", fence(t));
  }
  return out.join("\n") + "\n";
}

if (import.meta.main) {
  const text = await renderNotices();
  const changed = !existsSync(NOTICES_FILE) || readFileSync(NOTICES_FILE, "utf8") !== text;
  writeFileSync(NOTICES_FILE, text);
  console.log(`${changed ? "wrote" : "unchanged"} ${NOTICES_FILE}`);
}
