import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

type Semver = { core: [number, number, number]; pre: string[] };

function parse(v: string): Semver | undefined {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(v.trim());
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4]?.split(".") ?? [] } : undefined;
}

function comparePre(a: string[], b: string[]): number {
  if (!a.length || !b.length) return b.length - a.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    if (x === y) continue;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) return Number(x) - Number(y);
    if (nx !== ny) return nx ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

export const isVersion = (v: string) => parse(v) !== undefined;

export function compareVersions(a: string, b: string): number | undefined {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return undefined;
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i]! - y.core[i]!;
  return comparePre(x.pre, y.pre);
}

const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
};

export function pluginRootVersion(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (!env.PAIRTTY_PLUGIN_ROOT) return undefined;
  const manifest = readJson(join(env.PAIRTTY_PLUGIN_ROOT, ".claude-plugin", "plugin.json")) as { name?: unknown; version?: unknown } | undefined;
  return manifest?.name === "pairtty" && typeof manifest.version === "string" ? manifest.version : undefined;
}

export function pluginVersion(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const root = pluginRootVersion(env);
  if (root) return root;
  const dir = env.CLAUDE_CODE_PLUGIN_CACHE_DIR || join(homedir(), ".claude", "plugins");
  const installed = readJson(join(dir, "installed_plugins.json")) as { plugins?: Record<string, { version?: unknown }[]> } | undefined;
  const versions = Object.entries(installed?.plugins ?? {})
    .filter(([id]) => id.startsWith("pairtty@"))
    .flatMap(([, entries]) => (Array.isArray(entries) ? entries.map((e) => e?.version) : []))
    .filter((v): v is string => typeof v === "string" && isVersion(v));
  return versions.sort((a, b) => compareVersions(b, a)!)[0];
}

export function staleNotice(binary: string, plugin: string | undefined): string | undefined {
  if (plugin === undefined || (compareVersions(binary, plugin) ?? 0) >= 0) return undefined;
  return `The pairtty binary (${binary}) is older than the pairtty plugin (${plugin}). Ask the user whether to run \`pairtty update\`; run it only when they say yes, and tell them what it printed. This MCP server uses the new binary after \`/mcp\` reconnects it or a new session starts.`;
}
