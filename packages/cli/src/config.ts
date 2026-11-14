import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { configErrors, DEFAULTS, parseComponents, type Components, type ConfigError } from "@pairtty/ui/config";

/** Whether pairtty opens a viewer itself when it renders and none is running. */
export type ViewerOpen = { open: "never" } | { open: "herdr"; direction: "right" | "down"; ratio?: number; focus: boolean };

export type Config = { path: string; components: Components; viewer: ViewerOpen };

export type Loaded = { ok: true; config: Config } | { ok: false; path: string; errors: ConfigError[] };

export const configPath = () => process.env.PAIRTTY_CONFIG || join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "pairtty", "config.toml");

const viewer = z
  .strictObject({
    open: z.enum(["never", "herdr"]).default("never"),
    direction: z.enum(["right", "down"]).default("right"),
    ratio: z.number().gt(0).lt(1).optional(),
    focus: z.boolean().default(false),
  })
  .transform(({ open, ...rest }): ViewerOpen => (open === "herdr" ? { open, ...rest } : { open }));

const file = z.strictObject({ components: z.unknown().optional(), viewer: viewer.default({ open: "never" }) });

/** Read the config file. A missing file is the defaults. Read on every call, so edits apply without a restart. */
export function loadConfig(): Loaded {
  const path = configPath();
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { ok: true, config: { path, components: DEFAULTS, viewer: { open: "never" } } };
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
  if (parsed.success && components.ok) return { ok: true, config: { path, components: components.components, viewer: parsed.data.viewer } };
  return { ok: false, path, errors: [...(parsed.success ? [] : configErrors(parsed.error.issues)), ...(components.ok ? [] : components.errors)] };
}

/** One line saying what the config turns on and off, for `pairtty config`. */
export function configSummary(c: Config): string {
  const off = [...DEFAULTS.enabled].filter((n) => !c.components.enabled.has(n));
  const parts = [
    existsSync(c.path) ? undefined : "no file, so the defaults",
    `${c.components.enabled.size} of ${DEFAULTS.enabled.size} built-in components on${off.length ? ` (off: ${off.join(", ")})` : ""}`,
    c.components.defines.size ? `custom: ${[...c.components.defines.keys()].join(", ")}` : undefined,
    c.viewer.open === "herdr" ? `opens a viewer in a herdr pane (${c.viewer.direction}) when none is running` : "never opens a viewer",
  ];
  return parts.filter(Boolean).join("; ");
}

/** `file: key.path: message`, one per line. */
export const formatConfigErrors = (r: { path: string; errors: ConfigError[] }) =>
  r.errors.map((e) => `${r.path}: ${e.path ? `${e.path}: ` : ""}${e.message}`).join("\n");
