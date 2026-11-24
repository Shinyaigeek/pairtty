import { accessSync, constants, existsSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { compareVersions } from "./version.ts";

const RELEASES = "https://api.github.com/repos/Shinyaigeek/pairtty/releases";
const API_MS = 30_000;
const DOWNLOAD_MS = 10 * 60_000;

export function assetName(platform: string, arch: string): string | undefined {
  return (platform === "linux" || platform === "darwin") && (arch === "x64" || arch === "arm64") ? `pairtty-${platform}-${arch}` : undefined;
}

type Release = { tag: string; assets: Map<string, string> };

function parseRelease(json: unknown): Release | undefined {
  const j = json as { tag_name?: unknown; assets?: unknown } | null;
  if (typeof j?.tag_name !== "string" || !Array.isArray(j.assets)) return undefined;
  const assets = new Map<string, string>();
  for (const a of j.assets as { name?: unknown; browser_download_url?: unknown }[])
    if (typeof a?.name === "string" && typeof a.browser_download_url === "string") assets.set(a.name, a.browser_download_url);
  return { tag: j.tag_name, assets };
}

type Installed = { ok: true; path: string } | { ok: false; reason: string };

/** The package manager that put the binary at `path`, by where it lives, with the command that updates it. */
export function managedBy(path: string): { manager: string; command: string } | undefined {
  if (/\/node_modules\/pairtty-(linux|darwin)-(x64|arm64)\/bin\/pairtty$/.test(path)) return { manager: "npm", command: "npm install -g pairtty@latest" };
  if (/\/Cellar\/pairtty\//.test(path)) return { manager: "Homebrew", command: "brew upgrade pairtty" };
  return undefined;
}

function installedBinary(): Installed {
  if (!Bun.main.startsWith("/$bunfs/"))
    return { ok: false, reason: `pairtty runs from source (${Bun.main}), so there is no binary to update. Run git pull in the checkout instead.` };
  let path = process.execPath;
  try {
    path = realpathSync(path);
  } catch {}
  const managed = managedBy(path);
  if (managed) return { ok: false, reason: `${path} was installed by ${managed.manager}. Run ${managed.command} instead.` };
  const dir = dirname(path);
  if (basename(dir) === "dist" && existsSync(join(dir, "..", "package.json")))
    return { ok: false, reason: `${path} was built from a source checkout. Run git pull and bun run build in ${dirname(dir)} instead.` };
  try {
    accessSync(dir, constants.W_OK);
  } catch {
    return {
      ok: false,
      reason: `cannot write ${dir}, so ${path} cannot be replaced. Run install.sh as a user who can write there, or with PAIRTTY_INSTALL_DIR set to a directory you own.`,
    };
  }
  return { ok: true, path };
}

async function get(url: string): Promise<Response> {
  const r = await fetch(url, { headers: { "user-agent": "pairtty" }, signal: AbortSignal.timeout(DOWNLOAD_MS) });
  if (!r.ok) throw new Error(`${url} answered HTTP ${r.status}`);
  return r;
}

export async function runUpdate(current: string, pin: string | undefined, plugin: string | undefined): Promise<number> {
  const fail = (message: string) => {
    console.error(`pairtty: ${message}`);
    return 1;
  };
  const asset = assetName(process.platform, process.arch);
  if (!asset) return fail(`there is no release build for ${process.platform} ${process.arch}; build from source instead`);
  const installed = installedBinary();
  if (!installed.ok) return fail(installed.reason);

  const tag = pin && (pin.startsWith("v") ? pin : `v${pin}`);
  const api = `${process.env.PAIRTTY_RELEASE_URL || RELEASES}/${tag ? `tags/${tag}` : "latest"}`;
  let release: Release | undefined;
  try {
    const r = await fetch(api, { headers: { accept: "application/vnd.github+json", "user-agent": "pairtty" }, signal: AbortSignal.timeout(API_MS) });
    if (r.status === 404) return fail(tag ? `there is no release ${tag}` : "no release has been published yet");
    if (r.status === 403 || r.status === 429)
      return fail(`${api} answered HTTP ${r.status}; GitHub allows 60 unauthenticated API requests an hour, so try again later`);
    if (!r.ok) return fail(`${api} answered HTTP ${r.status}`);
    release = parseRelease(await r.json());
  } catch (e) {
    return fail(`cannot reach ${api}: ${(e as Error).message}`);
  }
  if (!release) return fail(`${api} did not return a release`);

  const next = release.tag.replace(/^v/, "");
  const order = compareVersions(next, current);
  if (order === undefined) return fail(`release tag ${release.tag} is not a version`);
  if (order === 0 || (!tag && order < 0)) {
    const ahead = plugin !== undefined && (compareVersions(plugin, next) ?? 0) > 0;
    console.log(`pairtty ${current} is up to date${ahead ? `; the plugin's version ${plugin} has no release yet` : ""}`);
    return 0;
  }

  const binUrl = release.assets.get(asset);
  const sumUrl = release.assets.get(`${asset}.sha256`);
  if (!binUrl || !sumUrl) return fail(`release ${release.tag} has no ${binUrl ? `${asset}.sha256` : asset}`);
  let bin: ArrayBuffer;
  let sum: string;
  console.error(`downloading ${binUrl}`);
  try {
    [bin, sum] = await Promise.all([get(binUrl).then((r) => r.arrayBuffer()), get(sumUrl).then((r) => r.text())]);
  } catch (e) {
    return fail(`download failed: ${(e as Error).message}; ${installed.path} was not changed`);
  }
  const want = sum.trim().split(/\s+/)[0];
  if (new Bun.CryptoHasher("sha256").update(bin).digest("hex") !== want)
    return fail(`${asset} does not match ${asset}.sha256 in release ${release.tag}; ${installed.path} was not changed`);

  // The rename is atomic within one directory, so an interrupted update leaves the old binary whole.
  const dir = dirname(installed.path);
  for (const f of readdirSync(dir)) if (f.startsWith(".pairtty.update.")) rmSync(join(dir, f), { force: true });
  const tmp = join(dir, `.pairtty.update.${process.pid}`);
  try {
    writeFileSync(tmp, new Uint8Array(bin), { mode: 0o755 });
    renameSync(tmp, installed.path);
  } catch (e) {
    return fail(`cannot replace ${installed.path}: ${(e as Error).message}`);
  } finally {
    rmSync(tmp, { force: true });
  }
  console.log(`${current} -> ${next}${order < 0 ? " (downgrade)" : ""}`);
  return 0;
}
