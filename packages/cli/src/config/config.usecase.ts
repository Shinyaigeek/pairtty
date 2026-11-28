import { dirname } from "node:path";
import { formatDuration } from "@pairtty/store/prune/prune.model";
import { configErrors } from "@pairtty/ui/config/config.model";
import { parseComponents } from "@pairtty/ui/config/config.usecase";
import { DEFAULTS } from "@pairtty/ui/registry.view";
import { configSchema, DEFAULT_STORE, type Config, type Loaded } from "./config.model.ts";
import { configFileExists, readConfigFile } from "./config.repository.ts";

export function loadConfig(): Loaded {
  const read = readConfigFile();
  const { path } = read;
  if ("missing" in read) return { ok: true, config: { path, components: DEFAULTS, viewer: { open: "never" }, theme: "auto", store: DEFAULT_STORE } };
  if ("errors" in read) return { ok: false, path, errors: read.errors };
  const { raw } = read;
  const parsed = configSchema.safeParse(raw);
  const components = parseComponents((raw as { components?: unknown }).components, { from: path, baseDir: dirname(path) });
  if (parsed.success && components.ok)
    return {
      ok: true,
      config: { path, components: components.components, viewer: parsed.data.viewer.open, theme: parsed.data.viewer.theme, store: parsed.data.store },
    };
  return { ok: false, path, errors: [...(parsed.success ? [] : configErrors(parsed.error.issues)), ...(components.ok ? [] : components.errors)] };
}

export function configSummary(c: Config): string {
  const off = [...DEFAULTS.enabled].filter((n) => !c.components.enabled.has(n));
  const parts = [
    configFileExists(c.path) ? undefined : "no file, so the defaults",
    `${c.components.enabled.size} of ${DEFAULTS.enabled.size} built-in components on${off.length ? ` (off: ${off.join(", ")})` : ""}`,
    c.components.defines.size ? `custom: ${[...c.components.defines.keys()].join(", ")}` : undefined,
    c.viewer.open === "never"
      ? "never opens a viewer"
      : `opens a viewer in a new ${c.viewer.open === "pane" ? "pane of the agent's multiplexer" : `${c.viewer.open} pane`} (${c.viewer.direction}) when none shows its session`,
    c.theme === "auto" ? undefined : `${c.theme} theme`,
    !c.store.dailyPrune
      ? "never prunes on its own"
      : c.store.olderThanMs === DEFAULT_STORE.olderThanMs
        ? undefined
        : `prunes what is idle for ${formatDuration(c.store.olderThanMs)}`,
  ];
  return parts.filter(Boolean).join("; ");
}
