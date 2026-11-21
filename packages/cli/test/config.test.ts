import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";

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
