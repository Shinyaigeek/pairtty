import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config/config.usecase.ts";

const dir = mkdtempSync(join(tmpdir(), "pairtty-config-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function load(toml: string) {
  const path = join(dir, "config.toml");
  writeFileSync(path, toml);
  process.env.PAIRTTY_CONFIG = path;
  return loadConfig();
}

test.each(["pane", "herdr", "tmux", "zellij", "wezterm", "kitty"])("open = %s parses with the placement defaults", (open) => {
  const r = load(`[viewer]\nopen = "${open}"\n`);
  expect(r.ok && r.config.viewer).toEqual({ open, direction: "right", focus: false });
});

test("open = never drops the placement", () => {
  const r = load(`[viewer]\nopen = "never"\ndirection = "down"\n`);
  expect(r.ok && r.config.viewer).toEqual({ open: "never" });
});

test("an unknown open value is an error naming viewer.open", () => {
  const r = load(`[viewer]\nopen = "ghostty"\n`);
  expect(r.ok).toBe(false);
  expect(!r.ok && r.errors.map((e) => e.path)).toEqual(["viewer.open"]);
});

test("[store] prune takes a duration or false, and defaults to 7 days", () => {
  const day = 86_400_000;
  const none = load("");
  expect(none.ok && none.config.store).toEqual({ dailyPrune: true, olderThanMs: 7 * day });
  const r = load(`[store]\nprune = "12h"\n`);
  expect(r.ok && r.config.store).toEqual({ dailyPrune: true, olderThanMs: day / 2 });
  const off = load(`[store]\nprune = false\n`);
  expect(off.ok && off.config.store).toEqual({ dailyPrune: false, olderThanMs: 7 * day });
});

test.each([`prune = "1w"`, `prune = true`, `prune = 7`, `keep = "7d"`])("[store] %s is an error naming its key", (line) => {
  const r = load(`[store]\n${line}\n`);
  expect(!r.ok && r.errors.map((e) => `${e.path}: ${e.message}`)).toEqual([
    line.startsWith("keep") ? "store.keep: unknown key" : 'store.prune: must be false or a duration like "30m", "12h" or "7d"',
  ]);
});

test("theme defaults to auto, with or without a viewer section", () => {
  const r = load(`[viewer]\nopen = "tmux"\n`);
  expect(r.ok && r.config.theme).toBe("auto");
  expect(r.ok && r.config.viewer).toEqual({ open: "tmux", direction: "right", focus: false });
  const empty = load("");
  expect(empty.ok && empty.config.theme).toBe("auto");
});

test.each(["auto", "dark", "light"])("theme = %s parses", (theme) => {
  const r = load(`[viewer]\ntheme = "${theme}"\n`);
  expect(r.ok && r.config.theme).toBe(theme as "auto");
  expect(r.ok && r.config.viewer).toEqual({ open: "never" });
});

test("an unknown theme is an error naming viewer.theme", () => {
  const r = load(`[viewer]\ntheme = "solarized"\n`);
  expect(r.ok).toBe(false);
  expect(!r.ok && r.errors.map((e) => e.path)).toEqual(["viewer.theme"]);
});
