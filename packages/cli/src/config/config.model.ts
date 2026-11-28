import { z } from "zod";
import { DEFAULT_OLDER_THAN_MS, parseDuration } from "@pairtty/store/prune/prune.model";
import type { Components, ConfigError } from "@pairtty/ui/config/config.model";
import { THEME_SETTINGS, type ThemeSetting } from "@pairtty/viewer/theme.model";

export const MULTIPLEXERS = ["herdr", "tmux", "zellij", "wezterm", "kitty"] as const;
export type Multiplexer = (typeof MULTIPLEXERS)[number];

export type Placement = { direction: "right" | "down"; ratio?: number; focus: boolean };

export type ViewerOpen = { open: "never" } | ({ open: "pane" | Multiplexer } & Placement);

export type Store = { dailyPrune: boolean; olderThanMs: number };

export type Config = { path: string; components: Components; viewer: ViewerOpen; theme: ThemeSetting; store: Store };

export type Loaded = { ok: true; config: Config } | { ok: false; path: string; errors: ConfigError[] };

const viewer = z
  .strictObject({
    open: z.enum(["never", "pane", ...MULTIPLEXERS]).default("never"),
    direction: z.enum(["right", "down"]).default("right"),
    ratio: z.number().gt(0).lt(1).optional(),
    focus: z.boolean().default(false),
    theme: z.enum(THEME_SETTINGS).default("auto"),
  })
  .transform(({ open, theme, ...rest }): { open: ViewerOpen; theme: ThemeSetting } => ({ open: open === "never" ? { open } : { open, ...rest }, theme }));

export const DEFAULT_STORE: Store = { dailyPrune: true, olderThanMs: DEFAULT_OLDER_THAN_MS };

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

export const configSchema = z.strictObject({ components: z.unknown().optional(), viewer: viewer.prefault({}), store: store.default(DEFAULT_STORE) });

export const formatConfigErrors = (r: { path: string; errors: ConfigError[] }) =>
  r.errors.map((e) => `${r.path}: ${e.path ? `${e.path}: ` : ""}${e.message}`).join("\n");
