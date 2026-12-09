import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const UPSTREAM = "https://github.com/thesysdev/openui.git";
export const COMMIT = "41b22dd83c86d4745ef11a7e20262d50be08acba";
export const VERSION = "1.0";

const CACHE = resolve(import.meta.dir, "../../../node_modules/.cache/openui-fixtures", COMMIT);
const FETCHED = join(CACHE, ".fetched");
const GIT_TIMEOUT_MS = 120_000;

// git exports GIT_DIR and its relatives to hooks and to `rebase --exec`. With them set, the commands below would act on the caller's repository.
const outsideAnyRepository = (env: Record<string, string | undefined>) => Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith("GIT_")));

function fetchPinned(): string {
  const dir = join(CACHE, "spec/fixtures", VERSION);
  if (existsSync(FETCHED)) return dir;
  // A fetch that stopped halfway, or a second run beside this one, never leaves a cache that looks whole: the tree is renamed into place once it is complete.
  const building = `${CACHE}.${process.pid}`;
  rmSync(building, { recursive: true, force: true });
  mkdirSync(building, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: building, env: outsideAnyRepository(process.env), stdio: ["ignore", "ignore", "inherit"], timeout: GIT_TIMEOUT_MS });
  git("init", "-q");
  git("remote", "add", "origin", UPSTREAM);
  git("sparse-checkout", "set", `spec/fixtures/${VERSION}`);
  git("fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", COMMIT);
  git("checkout", "-q", "FETCH_HEAD");
  writeFileSync(join(building, ".fetched"), `${COMMIT}\n`);
  rmSync(CACHE, { recursive: true, force: true });
  try {
    renameSync(building, CACHE);
  } catch (e) {
    rmSync(building, { recursive: true, force: true });
    if (!existsSync(FETCHED)) throw e;
  }
  return dir;
}

export type Case = { id: string; area: string; files: Record<string, string> };
export type Fixtures = { dir: string; library: string; cases: Case[] };

// OPENUI_FIXTURES points at another fixture folder, as it does for the upstream runners.
export function loadFixtures(env: Record<string, string | undefined> = process.env): Fixtures {
  const dir = env.OPENUI_FIXTURES ? resolve(env.OPENUI_FIXTURES) : fetchPinned();
  const dirs = (p: string) =>
    readdirSync(p, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  const cases = dirs(dir).flatMap((area) =>
    dirs(join(dir, area)).map((name) => ({
      id: `${area}/${name}`,
      area,
      files: Object.fromEntries(readdirSync(join(dir, area, name)).map((f) => [f, readFileSync(join(dir, area, name, f), "utf8")])),
    })),
  );
  return { dir, library: readFileSync(join(dir, "library.json"), "utf8"), cases };
}

export type Level = "program" | "interactions";

// `bun run conformance` sets PAIRTTY_CONFORMANCE_REPORT to a directory and builds the README table from what lands there.
export function writeReport(level: Level, passed: Record<string, boolean>, env: Record<string, string | undefined> = process.env) {
  if (env.PAIRTTY_CONFORMANCE_REPORT) writeFileSync(join(env.PAIRTTY_CONFORMANCE_REPORT, `${level}.json`), JSON.stringify(passed, null, 2) + "\n");
}
