import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Traces of a Quint spec in the Informal Trace Format, decoded to plain values:
 * bigints become numbers, maps become Map, sets become Set, Option picks
 * become the value or undefined.
 */
export interface Step {
  action: string;
  picks: Record<string, unknown>;
  state: Record<string, unknown>;
}

const REPO = resolve(import.meta.dir, "../../../..");

function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("#bigint" in o) return Number(o["#bigint"]);
    if ("#map" in o) return new Map((o["#map"] as [unknown, unknown][]).map(([k, x]) => [decode(k), decode(x)]));
    if ("#set" in o) return new Set((o["#set"] as unknown[]).map(decode));
    if ("#tup" in o) return (o["#tup"] as unknown[]).map(decode);
    if ("tag" in o && "value" in o && (o.tag === "Some" || o.tag === "None")) return o.tag === "Some" ? decode(o.value) : undefined;
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, decode(x)]));
  }
  return v;
}

/** Runs `quint run --mbt` with a fixed seed and returns each trace as its steps (the init state first). */
export function quintTraces(spec: string, main: string, opts: { seed: string; traces: number; steps: number }): Step[][] {
  const out = mkdtempSync(join(tmpdir(), "quint-itf-"));
  const run = spawnSync(
    join(REPO, "node_modules/.bin/quint"),
    [
      "run",
      join(REPO, spec),
      "--main",
      main,
      "--backend",
      "typescript",
      "--mbt",
      "--seed",
      opts.seed,
      "--max-samples",
      String(opts.traces),
      "--n-traces",
      String(opts.traces),
      "--max-steps",
      String(opts.steps),
      "--out-itf",
      join(out, "t{seq}.itf.json"),
    ],
    { encoding: "utf8" },
  );
  if (run.status !== 0) throw new Error(`quint run failed:\n${run.stdout}${run.stderr}`);
  return readdirSync(out)
    .sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]))
    .map((f) => {
      const itf = JSON.parse(readFileSync(join(out, f), "utf8")) as { states: Record<string, unknown>[] };
      return itf.states.map((s) => {
        const state: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(s)) if (!k.startsWith("#") && !k.startsWith("mbt::")) state[k.split("::").pop()!] = decode(v);
        const picks = decode(s["mbt::nondetPicks"]) as Record<string, unknown>;
        return { action: String(s["mbt::actionTaken"]), picks, state };
      });
    });
}
