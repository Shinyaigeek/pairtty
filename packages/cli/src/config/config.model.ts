import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { DEFAULT_OLDER_THAN_MS, formatDuration, parseDuration } from "@pairtty/store/prune/prune.model";
import { configErrors, type Components, type ConfigError } from "@pairtty/ui/config/config.model";
import { DEFAULTS } from "@pairtty/ui/registry.view";
import { parseComponents } from "@pairtty/ui/config/config.usecase";
import { THEME_SETTINGS, type ThemeSetting } from "@pairtty/viewer/theme.model";

export const MULTIPLEXERS = ["herdr", "tmux", "zellij", "wezterm", "kitty"] as const;
export type Multiplexer = (typeof MULTIPLEXERS)[number];

export type Placement = { direction: "right" | "down"; ratio?: number; focus: boolean };

export type ViewerOpen = { open: "never" } | ({ open: "pane" | Multiplexer } & Placement);

export type Store = { dailyPrune: boolean; olderThanMs: number };

export type Config = { path: string; components: Components; viewer: ViewerOpen; theme: ThemeSetting; store: Store };

export type Loaded = { ok: true; config: Config } | { ok: false; path: string; errors: ConfigError[] };

export const configPath = () => process.env.PAIRTTY_CONFIG || join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "pairtty", "config.toml");

const viewer = z
  .strictObject({
    open: z.enum(["never", "pane", ...MULTIPLEXERS]).default("never"),
    direction: z.enum(["right", "down"]).default("right"),
    ratio: z.number().gt(0).lt(1).optional(),
    focus: z.boolean().default(false),
    theme: z.enum(THEME_SETTINGS).default("auto"),
  })
  .transform(({ open, theme, ...rest }): { open: ViewerOpen; theme: ThemeSetting } => ({ open: open === "never" ? { open } : { open, ...rest }, theme }));

const DEFAULT_STORE: Store = { dailyPrune: true, olderThanMs: DEFAULT_OLDER_THAN_MS };

const store = z
  .strictObject({
    prune: z
      .unknown()
      .optional()
      .transform((v, ctx): Store => {
        if (v === undefined) return DEFAULT_STORE;
        if (v === false) return { ...DEFAULT_STORE, dailyPrune: false };
        const ms = typeof v === "string" ? parseDuration(v) : null;
        if (ms !== null) return { dailyPrune: true, olderThanMs: ms };
        ctx.addIssue({ code: "custom", message: 'must be false or a duration like "30m", "12h" or "7d"' });
        return z.NEVER;
      }),
  })
  .transform((s) => s.prune);

const file = z.strictObject({ components: z.unknown().optional(), viewer: viewer.prefault({}), store: store.default(DEFAULT_STORE) });

export function loadConfig(): Loaded {
  const path = configPath();
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      return { ok: true, config: { path, components: DEFAULTS, viewer: { open: "never" }, theme: "auto", store: DEFAULT_STORE } };
    return { ok: false, path, errors: [{ path: "", message: `cannot read: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}` }] };
  }
  let raw: unknown;
  try {
    raw = Bun.TOML.parse(text);
  } catch (e) {
    return { ok: false, path, errors: [{ path: "", message: `not valid TOML: ${(e as Error).message}` }] };
  }
  const parsed = file.safeParse(raw);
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
    existsSync(c.path) ? undefined : "no file, so the defaults",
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

export const formatConfigErrors = (r: { path: string; errors: ConfigError[] }) =>
  r.errors.map((e) => `${r.path}: ${e.path ? `${e.path}: ` : ""}${e.message}`).join("\n");
