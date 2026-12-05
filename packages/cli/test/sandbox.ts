import { afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PANE_VARS } from "@pairtty/store/session/session.model";

const OWNED = [
  ...PANE_VARS,
  "TMUX",
  "HERDR_ENV",
  "ZELLIJ",
  "PAIRTTY_HOME",
  "PAIRTTY_CONFIG",
  "PAIRTTY_SESSION",
  "PAIRTTY_THEME",
  "PAIRTTY_PRUNE",
  "PAIRTTY_PLUGIN_ROOT",
  "PAIRTTY_RELEASE_URL",
  "CLAUDE_CODE_PLUGIN_CACHE_DIR",
  "HERDR_BIN_PATH",
  "PAIRTTY_TMUX_BIN",
  "PAIRTTY_ZELLIJ_BIN",
  "PAIRTTY_WEZTERM_BIN",
  "PAIRTTY_KITTEN_BIN",
] as const;

export function sandbox(prefix: string) {
  const before = Object.fromEntries(OWNED.map((k) => [k, process.env[k]]));
  const dirs: string[] = [];
  afterAll(() => {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });
  const tmp = () => {
    const d = mkdtempSync(join(tmpdir(), `pairtty-${prefix}-`));
    dirs.push(d);
    return d;
  };
  const reset = () => {
    for (const k of OWNED) delete process.env[k];
    const dir = tmp();
    process.env.PAIRTTY_HOME = join(dir, "home");
    process.env.PAIRTTY_CONFIG = join(dir, "config.toml");
    process.env.PAIRTTY_SESSION = "s";
    process.env.PAIRTTY_PRUNE = "0";
    process.env.CLAUDE_CODE_PLUGIN_CACHE_DIR = join(dir, "plugins");
    return dir;
  };
  return { reset, tmp };
}
