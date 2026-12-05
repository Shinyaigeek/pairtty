import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatConfigErrors } from "../src/config/config.model.ts";
import { configSummary, loadConfig } from "../src/config/config.usecase.ts";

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

const summary = (toml: string) => {
  const r = load(toml);
  if (!r.ok) throw new Error(formatConfigErrors(r));
  return configSummary(r.config);
};

test("pairtty config with no file says the defaults are in use", () => {
  process.env.PAIRTTY_CONFIG = join(dir, "absent.toml");
  const r = loadConfig();
  expect(r.ok && configSummary(r.config)).toMatch(/^no file, so the defaults; (\d+) of \1 built-in components on; never opens a viewer$/);
});

test("pairtty config names what the file turns off, adds and changes", () => {
  expect(summary(`[components]\nexclude = ["Markdown", "Table"]\n`)).toMatch(
    /^\d+ of \d+ built-in components on \(off: (Markdown, Table|Table, Markdown)\); never opens a viewer$/,
  );
  const risk = `[[components.define]]\nname = "Risk"\ndescription = "A risk."\nargs = [{ name = "text", type = "string" }]\nbody = "Callout(text)"\nexample = 'root = Risk("x")'\n`;
  expect(summary(risk)).toContain("; custom: Risk;");
  expect(summary(`[viewer]\nopen = "pane"\n`)).toContain("opens a viewer in a new pane of the agent's multiplexer (right) when none shows its session");
  expect(summary(`[viewer]\nopen = "tmux"\ndirection = "down"\n`)).toContain("opens a viewer in a new tmux pane (down) when none shows its session");
  expect(summary(`[viewer]\ntheme = "light"\n`)).toEndWith("; light theme");
  expect(summary(`[viewer]\ntheme = "auto"\n`)).not.toContain("theme");
  expect(summary(`[store]\nprune = false\n`)).toEndWith("; never prunes on its own");
  expect(summary(`[store]\nprune = "12h"\n`)).toEndWith("; prunes what is idle for 12h");
  expect(summary(`[store]\nprune = "7d"\n`)).not.toContain("prune");
});

test("a config file that is not TOML, or cannot be read, is an error on the file itself", () => {
  const bad = load(`[viewer\nopen = "tmux"\n`);
  expect(!bad.ok && bad.errors.map((e) => e.path)).toEqual([""]);
  expect(!bad.ok && bad.errors[0]!.message).toStartWith("not valid TOML: ");
  const folder = join(dir, "a-directory.toml");
  mkdirSync(folder);
  process.env.PAIRTTY_CONFIG = folder;
  const r = loadConfig();
  expect(r).toEqual({ ok: false, path: folder, errors: [{ path: "", message: "cannot read: EISDIR" }] });
  expect(!r.ok && formatConfigErrors(r)).toBe(`${folder}: cannot read: EISDIR`);
});

test("formatConfigErrors puts the file and key before each message, one per line", () => {
  const r = load(`[viewer]\nopen = "ghostty"\ntheme = "solarized"\n`);
  if (r.ok) throw new Error("two bad values loaded");
  expect(
    formatConfigErrors(r)
      .split("\n")
      .map((l) => l.split(": ").slice(0, 2)),
  ).toEqual([
    [r.path, "viewer.open"],
    [r.path, "viewer.theme"],
  ]);
});

test("XDG_CONFIG_HOME locates the file when PAIRTTY_CONFIG is unset", () => {
  const before = { PAIRTTY_CONFIG: process.env.PAIRTTY_CONFIG, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME };
  delete process.env.PAIRTTY_CONFIG;
  process.env.XDG_CONFIG_HOME = join(dir, "xdg");
  const r = loadConfig();
  process.env.PAIRTTY_CONFIG = before.PAIRTTY_CONFIG;
  if (before.XDG_CONFIG_HOME === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = before.XDG_CONFIG_HOME;
  expect(r.ok && r.config.path).toBe(join(dir, "xdg", "pairtty", "config.toml"));
});
