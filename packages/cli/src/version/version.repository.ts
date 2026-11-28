import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { compareVersions, isVersion } from "./version.model.ts";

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
