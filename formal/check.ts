#!/usr/bin/env bun
// Runs every check that the decision records under formal/decisions declare.
//
//   bun formal/check.ts                 check everything
//   bun formal/check.ts --only 0002     check one record
//   bun formal/check.ts which <path>…   list the records that govern these files
//   bun formal/check.ts index           rewrite formal/INDEX.md from the records
//
// A record is the unit of accumulation: it names the decision in prose, the
// models that carry it, the tests that tie the models to the code, and the code
// it governs. This script keeps the four from drifting apart.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const FORMAL = import.meta.dir;
const REPO = resolve(FORMAL, "..");
const DECISIONS = join(FORMAL, "decisions");
const WORKFLOW = ".github/workflows/formal.yml";
const INDEX = join(FORMAL, "INDEX.md");
const QUINT = join(REPO, "node_modules/.bin/quint");

const TLC = {
  version: "1.7.4",
  url: "https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar",
  sha256: "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88",
};
// quint run is random simulation. A fixed seed makes a run reproducible, and the
// sample count is the budget a `holds` claim stands on.
const QUINT_SEED = "0x70616972747479";
const QUINT_SAMPLES = 2000;
const QUINT_STEPS = 30;

const STATUSES = ["proposed", "accepted", "superseded"] as const;
const FIELDS = ["id", "title", "status", "date", "supersedes", "governs", "checks"];

type Verdict = "holds" | "violates";
type Check =
  | { kind: "tlc"; module: string; cfg: string; verdict: Verdict; properties: string[] }
  | { kind: "quint-verify" | "quint-run"; spec: string; main: string; verdict: Verdict; properties: string[] }
  | { kind: "quint-test"; spec: string; main: string }
  | { kind: "bun"; file: string; title: string };
interface Decision {
  id: string;
  file: string;
  title: string;
  status: string;
  supersedes: string[];
  governs: string[];
  checks: Check[];
}
interface Result {
  ok: boolean;
  summary: string;
  out?: string;
}

const problems: string[] = [];
const problem = (where: string, message: string) => problems.push(`${where}: ${message}`);

function verdictOf(rest: string[]): { verdict: Verdict; properties: string[] } | null {
  const [verdict, ...properties] = rest;
  if (verdict === "holds" && properties.length > 0) return { verdict, properties };
  if (verdict === "violates" && properties.length === 1) return { verdict, properties };
  return null;
}

function parseCheck(line: string, where: string): Check | null {
  const bun = /^bun (\S+) :: (.+)$/.exec(line);
  if (bun) return { kind: "bun", file: bun[1]!, title: bun[2]! };
  const [kind, ...rest] = line.split(/\s+/);
  if (kind === "tlc") {
    const [module, cfg, ...tail] = rest;
    const v = verdictOf(tail);
    if (module && cfg && v) return { kind, module, cfg, ...v };
    problem(where, `tlc check must be "tlc <spec.tla> <model.cfg> holds <Invariant>…" or "… violates <Invariant>", got "${line}"`);
    return null;
  }
  if (kind === "quint") {
    const [sub, spec, main, ...tail] = rest;
    if (sub === "test" && spec && main && tail.length === 0) return { kind: "quint-test", spec, main };
    const v = verdictOf(tail);
    if ((sub === "verify" || sub === "run") && spec && main && v) return { kind: `quint-${sub}`, spec, main, ...v };
    problem(
      where,
      `quint check must be "quint test <spec.qnt> <Module>" or "quint verify|run <spec.qnt> <Module> holds <Invariant>…" or "… violates <Invariant>", got "${line}"`,
    );
    return null;
  }
  problem(where, `unknown check "${line}"`);
  return null;
}

/** Frontmatter is a flat `key: value` block where a key with no value starts a `- item` list. */
function parseDecision(file: string): Decision | null {
  const where = relative(REPO, file);
  const text = readFileSync(file, "utf8");
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) {
    problem(where, "missing frontmatter");
    return null;
  }
  const fields: Record<string, string | string[]> = {};
  let list: string[] | null = null;
  for (const line of match[1]!.split("\n")) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    const pair = /^([a-z]+):\s*(.*)$/.exec(line);
    if (item && list) list.push(item[1]!.trim());
    else if (pair) {
      const [, key, value] = pair as unknown as [string, string, string];
      if (!FIELDS.includes(key)) problem(where, `unknown frontmatter key "${key}"`);
      if (key in fields) problem(where, `frontmatter key "${key}" appears twice`);
      list = value === "" ? [] : null;
      fields[key] = list ?? value.trim();
    } else if (line.trim() !== "") problem(where, `cannot parse frontmatter line "${line}"`);
  }
  const listOf = (key: string) => (Array.isArray(fields[key]) ? (fields[key] as string[]) : []);
  const id = /^(\d{4})-/.exec(relative(DECISIONS, file))?.[1] ?? "";
  if (!id) problem(where, "file name must start with a four-digit id");
  if (fields.id !== id) problem(where, `frontmatter id "${fields.id}" does not match the file name`);
  if (!fields.title) problem(where, "missing title");
  if (!STATUSES.includes(fields.status as (typeof STATUSES)[number])) problem(where, `status must be one of ${STATUSES.join(", ")}`);
  return {
    id,
    file: where,
    title: String(fields.title ?? ""),
    status: String(fields.status ?? ""),
    supersedes: listOf("supersedes"),
    governs: listOf("governs"),
    checks: listOf("checks")
      .map((line) => parseCheck(line, where))
      .filter((c): c is Check => c !== null),
  };
}

function loadDecisions(): Decision[] {
  return readdirSync(DECISIONS)
    .filter((name) => name.endsWith(".md") && name !== "TEMPLATE.md")
    .sort()
    .map((name) => parseDecision(join(DECISIONS, name)))
    .filter((d): d is Decision => d !== null);
}

function walk(dir: string, keep: (name: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || entry.name.startsWith("_")) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path, keep);
    return keep(entry.name) ? [path] : [];
  });
}

function filesOf(check: Check): string[] {
  switch (check.kind) {
    case "tlc":
      return [check.module, check.cfg];
    case "bun":
      return [join("..", check.file)];
    default:
      return [check.spec];
  }
}

/** Everything that can be wrong without running a checker. */
function lint(decisions: Decision[]): void {
  const byId = new Map<string, Decision>();
  for (const d of decisions) {
    const other = byId.get(d.id);
    if (other) problem(d.file, `id ${d.id} is already used by ${other.file}`);
    byId.set(d.id, d);
  }
  const supersededBy = new Map<string, string>();
  for (const d of decisions) {
    for (const id of d.supersedes) {
      const old = byId.get(id);
      if (!old) problem(d.file, `supersedes unknown record ${id}`);
      else if (old.status !== "superseded") problem(d.file, `supersedes ${id}, whose status is still "${old.status}"`);
      supersededBy.set(id, d.id);
    }
    // A superseded record is history: its checks do not run, and the code, models
    // and tests it named have moved on with the record that replaced it.
    if (d.status === "superseded") continue;
    if (d.status === "accepted" && d.checks.length === 0) problem(d.file, "an accepted record must declare at least one check");
    if (d.status === "accepted" && !d.checks.some((c) => c.kind === "bun"))
      problem(d.file, "an accepted record must name at least one test that runs the real code; a model alone only says the model is right");
    for (const path of d.governs) {
      if (!existsSync(join(REPO, path)))
        problem(d.file, `governs "${path}", which no longer exists. Point it at where the code moved, or supersede the record.`);
    }
    for (const check of d.checks) {
      const missing = filesOf(check).filter((f) => !existsSync(join(FORMAL, f)));
      for (const f of missing) problem(d.file, `check refers to missing file "${f}"`);
      if (missing.length > 0) continue;
      if (check.kind === "tlc") {
        // The record's table names the invariants, so the model has to be checking those.
        const checked = cfgInvariants(readFileSync(join(FORMAL, check.cfg), "utf8"));
        for (const p of check.properties) if (!checked.includes(p)) problem(d.file, `${check.cfg} does not list ${p} under INVARIANTS`);
        if (check.verdict === "violates" && checked.length !== 1)
          problem(d.file, `${check.cfg} must check only ${check.properties[0]}, so the violation can only be that one`);
      }
      if (check.kind === "quint-verify" || check.kind === "quint-run" || check.kind === "quint-test") {
        const source = readFileSync(join(FORMAL, check.spec), "utf8");
        if (!new RegExp(`^\\s*module\\s+${check.main}\\s*\\{`, "m").test(source)) problem(d.file, `${check.spec} has no module ${check.main}`);
        if (check.kind !== "quint-test")
          for (const p of check.properties) if (!new RegExp(`\\b(val|def)\\s+${p}\\b`).test(source)) problem(d.file, `${check.spec} defines no ${p}`);
      }
      if (check.kind === "bun") lintTest(d, check);
    }
  }
  for (const d of decisions) {
    if (d.status === "superseded" && !supersededBy.has(d.id)) problem(d.file, 'status is "superseded" but no record supersedes it');
  }

  const live = decisions.filter((d) => d.status !== "superseded").flatMap((d) => d.checks);
  const claimedCfgs = new Set(live.flatMap((c) => (c.kind === "tlc" ? [c.cfg] : [])));
  for (const cfg of walk(join(FORMAL, "tla"), (name) => name.endsWith(".cfg"))) {
    const rel = relative(FORMAL, cfg);
    if (!claimedCfgs.has(rel)) problem(rel, "no live decision record checks this model. Add it to a record or delete it.");
  }
  const claimedSpecs = new Set(live.flatMap((c) => (c.kind === "tlc" ? [c.module] : c.kind === "bun" ? [] : [c.spec])));
  for (const spec of [...walk(join(FORMAL, "quint"), (n) => n.endsWith(".qnt")), ...walk(join(FORMAL, "tla"), (n) => n.endsWith(".tla"))]) {
    const rel = relative(FORMAL, spec);
    const imported = spec.endsWith(".tla") ? false : isImported(rel);
    if (!claimedSpecs.has(rel) && !imported && !isExtended(rel)) problem(rel, "no live decision record checks this spec. Add it to a record or delete it.");
  }
}

/** A .qnt file that only holds a module other specs import is checked through them. */
function isImported(rel: string): boolean {
  const name = rel
    .split("/")
    .pop()!
    .replace(/\.qnt$/, "");
  return walk(join(FORMAL, "quint"), (n) => n.endsWith(".qnt")).some((f) => f !== join(FORMAL, rel) && readFileSync(f, "utf8").includes(`from "./${name}"`));
}

/** A .tla file that only holds definitions other specs EXTEND is checked through them. */
function isExtended(rel: string): boolean {
  if (!rel.endsWith(".tla")) return false;
  const name = rel
    .split("/")
    .pop()!
    .replace(/\.tla$/, "");
  return walk(join(FORMAL, "tla"), (n) => n.endsWith(".tla")).some(
    (f) => f !== join(FORMAL, rel) && new RegExp(`EXTENDS[^\\n]*\\b${name}\\b`).test(readFileSync(f, "utf8")),
  );
}

/**
 * The record names each test by title, so the property it claims has to be in
 * the file, and has to be one that runs and can fail.
 */
function lintTest(decision: Decision, check: Extract<Check, { kind: "bun" }>): void {
  const source = readFileSync(join(REPO, check.file), "utf8");
  if (!source.includes(`"${check.title}"`)) problem(decision.file, `${check.file} has no test titled "${check.title}"`);
  const escape = /\b(?:it|test|describe)\.(skip|todo|only|failing|skipIf|if|todoIf)\b/.exec(source);
  if (escape) problem(decision.file, `${check.file} uses .${escape[1]}, so a test a record relies on may not run`);
}

/** A record whose code can change without the workflow running is a record nobody checks. */
function lintWorkflowPaths(decisions: Decision[]): void {
  const workflow = readFileSync(join(REPO, WORKFLOW), "utf8");
  const watched = [...workflow.matchAll(/^\s+- "([^"]+)\/\*\*"$/gm)].map((m) => m[1]!);
  for (const d of decisions.filter((d) => d.status !== "superseded")) {
    for (const path of d.governs) {
      if (!watched.some((w) => path === w || path.startsWith(`${w}/`)))
        problem(d.file, `governs "${path}", but ${WORKFLOW} does not run when it changes. Add its directory to "paths".`);
    }
  }
}

/** TLC and quint verify's TLC backend both need Java; Apalache, which quint uses to translate, needs 21. */
function javaEnv(): NodeJS.ProcessEnv {
  const home = process.env.FORMAL_JAVA_HOME;
  if (!home) return process.env;
  return { ...process.env, JAVA_HOME: home, PATH: `${join(home, "bin")}:${process.env.PATH}` };
}

function tlcJar(): string {
  const cache = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "pairtty-formal");
  const jar = join(cache, `tla2tools-${TLC.version}.jar`);
  if (!existsSync(jar)) {
    mkdirSync(cache, { recursive: true });
    const fetched = spawnSync("curl", ["-fsSL", "-o", jar, TLC.url], { stdio: "inherit" });
    if (fetched.status !== 0) throw new Error(`could not download ${TLC.url}`);
  }
  const digest = createHash("sha256").update(readFileSync(jar)).digest("hex");
  if (digest !== TLC.sha256) throw new Error(`${jar} has sha256 ${digest}, expected ${TLC.sha256}. Delete it and rerun.`);
  return jar;
}

const elapsed = (started: number) => `${((Date.now() - started) / 1000).toFixed(1)}s`;

function runTlc(check: Extract<Check, { kind: "tlc" }>, jar: string): Result {
  const module = join(FORMAL, check.module);
  const started = Date.now();
  const run = spawnSync(
    "java",
    [
      "-XX:+UseParallelGC",
      // TLC unpacks its standard modules into the temp dir; two runs sharing one overwrite each other.
      `-Djava.io.tmpdir=${mkdtempSync(join(tmpdir(), "tlc-tmp-"))}`,
      "-cp",
      jar,
      "tlc2.TLC",
      "-config",
      join(FORMAL, check.cfg),
      // One worker makes the search breadth-first, so a counterexample is the
      // shortest one and the same one on every run. The models are small.
      "-workers",
      "1",
      "-metadir",
      mkdtempSync(join(tmpdir(), "tlc-")),
      module,
    ],
    { cwd: dirname(module), encoding: "utf8", env: javaEnv() },
  );
  const out = `${run.stdout}${run.stderr}`;
  const states = /([\d,]+) distinct states found/.exec(out)?.[1] ?? "?";
  const summary = `${states} states, ${elapsed(started)}`;
  if (check.verdict === "holds") return run.status === 0 ? { ok: true, summary } : { ok: false, summary, out };
  // A model of a rejected design has to fail, and fail for the stated reason.
  const [property] = check.properties;
  return out.includes(`Invariant ${property} is violated`)
    ? { ok: true, summary: `${summary}, violates ${property} as recorded` }
    : { ok: false, summary, out: `expected ${property} to be violated\n${out}` };
}

function runQuint(check: Exclude<Check, { kind: "tlc" | "bun" }>): Result {
  const spec = join(FORMAL, check.spec);
  const started = Date.now();
  // The spec goes right after the subcommand: --invariants takes every word after it.
  const args =
    check.kind === "quint-test"
      ? ["test", spec, "--main", check.main]
      : check.kind === "quint-run"
        ? [
            "run",
            spec,
            "--main",
            check.main,
            "--backend",
            "typescript",
            "--seed",
            QUINT_SEED,
            "--max-samples",
            String(QUINT_SAMPLES),
            "--max-steps",
            String(QUINT_STEPS),
            "--invariants",
            ...check.properties,
          ]
        : ["verify", spec, "--main", check.main, "--backend", "tlc", "--invariants", ...check.properties];
  const run = spawnSync(QUINT, args, { cwd: dirname(spec), encoding: "utf8", env: javaEnv() });
  const out = `${run.stdout}${run.stderr}`;
  const states = /([\d,]+) distinct states found/.exec(out)?.[1];
  const summary = [check.kind === "quint-run" ? `${QUINT_SAMPLES} samples × ${QUINT_STEPS} steps` : states ? `${states} states` : "", elapsed(started)]
    .filter(Boolean)
    .join(", ");
  if (check.kind === "quint-test" || check.verdict === "holds") return run.status === 0 ? { ok: true, summary } : { ok: false, summary, out };
  const [property] = check.properties;
  const violated = run.status !== 0 && (check.kind === "quint-run" ? out.includes(`❌ ${property}`) : /found a counterexample/.test(out));
  return violated
    ? { ok: true, summary: `${summary}, violates ${property} as recorded` }
    : { ok: false, summary, out: `expected ${property} to be violated\n${out}` };
}

function cfgInvariants(cfg: string): string[] {
  const names: string[] = [];
  let inside = false;
  for (const line of cfg.split("\n")) {
    if (/^[A-Z_]+/.test(line)) inside = /^INVARIANTS?\b/.test(line);
    if (inside)
      names.push(
        ...line
          .replace(/^INVARIANTS?/, "")
          .split(/\s+/)
          .filter(Boolean),
      );
  }
  return names;
}

/**
 * One line per record: what holds and what is known to break. Written from the
 * records' own checks, so it cannot say something the checks do not.
 */
function renderIndex(decisions: Decision[]): string {
  const names = (d: Decision, verdict: Verdict) =>
    [...new Set(d.checks.flatMap((c) => ("verdict" in c && c.verdict === verdict ? c.properties : [])))]
      .filter((p) => p !== "TypeOK")
      .map((p) => `\`${p}\``)
      .join(" ");
  const rows = decisions.map(
    (d) => `| [${d.id}](${d.file.replace("formal/", "")}) | ${d.title} | ${d.status} | ${names(d, "holds")} | ${names(d, "violates")} |`,
  );
  return [
    "# Decision records",
    "",
    "Written by `bun run formal index`; do not edit by hand. Some invariants hold only under conditions the record states, so read the record.",
    "",
    "| Id | Decision | Status | Holds | Counterexample found |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

function which(paths: string[]): void {
  const decisions = loadDecisions().filter((d) => d.status !== "superseded");
  const wanted = paths.map((p) => relative(REPO, resolve(p)));
  for (const d of decisions) {
    const hits = wanted.filter((p) => d.governs.some((g) => p === g || p.startsWith(`${g}/`)));
    if (hits.length > 0) console.log(`${d.file}  ${d.title}\n  governs ${hits.join(", ")}`);
  }
}

function label(d: Decision, c: Check): string {
  switch (c.kind) {
    case "tlc":
      return `${d.id} tlc ${c.cfg}`;
    case "bun":
      return `${d.id} bun ${c.title}`;
    default:
      return `${d.id} ${c.kind.replace("-", " ")} ${c.spec} ${c.main}${"properties" in c ? ` ${c.verdict} ${c.properties.join(" ")}` : ""}`;
  }
}

function main(): void {
  const args = process.argv.slice(2);
  if (args[0] === "which") return which(args.slice(1));
  if (args[0] === "index") return writeFileSync(INDEX, renderIndex(loadDecisions()));
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;

  const decisions = loadDecisions();
  lint(decisions);
  lintWorkflowPaths(decisions);
  if (!existsSync(INDEX) || readFileSync(INDEX, "utf8") !== renderIndex(decisions))
    problem("formal/INDEX.md", 'is out of date. Run "bun run formal index" and commit the result.');
  if (problems.length > 0) {
    console.error([...new Set(problems)].map((p) => `✗ ${p}`).join("\n"));
    process.exit(1);
  }

  let failed = 0;
  const report = (name: string, result: Result) => {
    console.log(`${result.ok ? "✓" : "✗"} ${name}${result.summary ? `  (${result.summary})` : ""}`);
    if (!result.ok) {
      failed += 1;
      console.log((result.out ?? "").trimEnd().replace(/^/gm, "    "));
    }
  };

  const live = decisions.filter((d) => d.status !== "superseded" && (!only || d.id === only));
  const checks = live.flatMap((d) => d.checks.filter((c) => c.kind !== "bun").map((c) => ({ d, c })));
  const jar = checks.some(({ c }) => c.kind === "tlc") ? tlcJar() : "";
  for (const { d, c } of checks) report(label(d, c), c.kind === "tlc" ? runTlc(c, jar) : runQuint(c as Exclude<Check, { kind: "tlc" | "bun" }>));
  console.log(`${live.length} records, ${failed} failed. Tests named by records run under "bun test".`);
  process.exit(failed === 0 ? 0 : 1);
}

main();
