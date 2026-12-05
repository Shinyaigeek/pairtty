#!/usr/bin/env bun
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");
const COVERAGE = join(ROOT, "packages/e2e/coverage");
const SOURCE = /^packages\/(?!e2e\/)[^/]+\/src\//;

type Lines = Map<number, number>;

function readLcov(path: string, into: Map<string, Lines>, count: boolean) {
  let lines: Lines | undefined;
  for (const row of readFileSync(path, "utf8").split("\n")) {
    if (row.startsWith("SF:")) {
      const file = relative(ROOT, join(ROOT, row.slice(3)));
      lines = SOURCE.test(file) ? (into.get(file) ?? into.set(file, new Map()).get(file)!) : undefined;
    } else if (lines && row.startsWith("DA:")) {
      const [line, hits] = row.slice(3).split(",").map(Number) as [number, number];
      lines.set(line, (lines.get(line) ?? 0) + (count ? hits : 0));
    }
  }
}

function ranges(numbers: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < numbers.length; i++) {
    const from = numbers[i]!;
    while (numbers[i + 1] === numbers[i]! + 1) i++;
    out.push(from === numbers[i] ? String(from) : `${from}-${numbers[i]}`);
  }
  return out.join(",");
}

const args = process.argv.slice(2);
const showUncovered = args.includes("--uncovered");
const tests = args.filter((a) => !a.startsWith("--"));
const dir = mkdtempSync(join(tmpdir(), "pairtty-e2e-coverage-"));
const bunTest = (extra: string[], env: Record<string, string>, stdio: "inherit" | "ignore") =>
  Bun.spawnSync(["bun", "test", ...extra], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", stdio, stdio] }).exitCode;

const baseline = join(dir, "baseline");
if (
  bunTest(["--coverage", "--coverage-reporter=lcov", `--coverage-dir=${baseline}`, join(COVERAGE, "entry.ts")], { PAIRTTY_COV_BASELINE: "1" }, "ignore") !== 0
) {
  console.error("e2e-coverage: could not load every source file to learn its executable lines");
  process.exit(1);
}
const suite = bunTest(
  tests.length ? tests : ["packages/e2e", "--parallel"],
  { PAIRTTY_BIN: join(COVERAGE, "pairtty"), PAIRTTY_COV_DIR: join(dir, "runs") },
  "inherit",
);

const files = new Map<string, Lines>();
readLcov(join(baseline, "lcov.info"), files, false);
let processes = 0;
for (const run of existsSync(join(dir, "runs")) ? readdirSync(join(dir, "runs")) : []) {
  const lcov = join(dir, "runs", run, "lcov.info");
  if (!existsSync(lcov)) continue;
  readLcov(lcov, files, true);
  processes++;
}
rmSync(dir, { recursive: true, force: true });

const rows = [...files]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([file, lines]) => ({ file, found: lines.size, hit: [...lines.values()].filter((h) => h > 0).length, lines }));
const pct = (hit: number, found: number) => (found ? ((100 * hit) / found).toFixed(1) : "100.0").padStart(5) + "%";
const width = Math.max(...rows.map((r) => r.file.length));
console.log(`\ne2e line coverage of packages/*/src, from ${processes} pairtty processes (suite exit ${suite})\n`);
for (const r of rows) {
  const missed = [...r.lines].filter(([, h]) => h === 0).map(([n]) => n);
  console.log(
    `${r.file.padEnd(width)}  ${pct(r.hit, r.found)}  ${String(r.hit).padStart(4)}/${String(r.found).padEnd(4)}${showUncovered && missed.length ? `  ${ranges(missed.sort((a, b) => a - b))}` : ""}`,
  );
}
const hit = rows.reduce((n, r) => n + r.hit, 0);
const found = rows.reduce((n, r) => n + r.found, 0);
console.log(`${"total".padEnd(width)}  ${pct(hit, found)}  ${String(hit).padStart(4)}/${String(found).padEnd(4)}`);
