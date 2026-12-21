import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMMIT, VERSION, type Level } from "../packages/conformance/src/fixtures.repository.ts";

const ROOT = join(import.meta.dir, "..");
const LEVELS: [Level, string][] = [
  ["program", "Level 1: program (lang-core)"],
  ["interactions", "Level 2: interaction (test host)"],
];

const dir = mkdtempSync(join(tmpdir(), "pairtty-conformance-"));
const run = Bun.spawnSync(["bun", "test", "packages/conformance"], {
  cwd: ROOT,
  env: { ...process.env, PAIRTTY_CONFORMANCE_REPORT: dir },
  stdio: ["ignore", "inherit", "inherit"],
});
const reports = LEVELS.flatMap(([level, title]) => {
  const file = join(dir, `${level}.json`);
  return existsSync(file) ? [{ title, passed: JSON.parse(readFileSync(file, "utf8")) as Record<string, boolean> }] : [];
});
rmSync(dir, { recursive: true, force: true });

const areas = [...new Set(reports.flatMap((r) => Object.keys(r.passed).map((id) => id.split("/")[0]!)))].sort();
const count = (passed: Record<string, boolean>, area?: string) => {
  const ids = Object.keys(passed).filter((id) => !area || id.startsWith(`${area}/`));
  return ids.length ? `${ids.filter((id) => passed[id]).length} / ${ids.length}` : "";
};
const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
const table = [
  `Fixtures: [\`spec/fixtures/${VERSION}\`](https://github.com/thesysdev/openui/tree/${COMMIT}/spec/fixtures/${VERSION}) of \`thesysdev/openui\` at commit \`${COMMIT.slice(0, 7)}\`.`,
  "",
  row(["Area", ...reports.map((r) => r.title)]),
  row(["---", ...reports.map(() => "---")]),
  ...areas.map((area) => row([area, ...reports.map((r) => count(r.passed, area))])),
  row(["**Total**", ...reports.map((r) => `**${count(r.passed)}**`)]),
].join("\n");
console.log(`\n${table}\n`);

process.exit(run.exitCode ?? 1);
