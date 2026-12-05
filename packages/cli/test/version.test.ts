import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareVersions, isVersion, staleNotice } from "../src/version/version.model.ts";
import { pluginVersion } from "../src/version/version.repository.ts";

test.each([
  ["0.1.0", "0.1.0", 0],
  ["v0.1.0", "0.1.0", 0],
  ["0.1.0", "0.2.0", -1],
  ["0.10.0", "0.9.9", 1],
  ["1.0.0", "0.99.99", 1],
  ["0.1.1", "0.1.0", 1],
  ["1.0.0-rc.1", "1.0.0", -1],
  ["1.0.0-rc.2", "1.0.0-rc.10", -1],
  ["1.0.0-alpha", "1.0.0-alpha.1", -1],
  ["1.0.0-alpha.beta", "1.0.0-alpha.1", 1],
  ["1.0.0+build.5", "1.0.0", 0],
  ["1.0.0-alpha", "1.0.0-beta", -1],
  ["1.0.0-rc.1", "v1.0.0-rc.1", 0],
])("compareVersions(%s, %s) has sign %d", (a, b, sign) => {
  expect(Math.sign(compareVersions(a, b)!)).toBe(sign);
  expect(Math.sign(compareVersions(b, a)!)).toBe(-sign || 0);
});

test.each(["", "latest", "1.0", "1.0.0.0", "01.x.0", "V0.2.0", "0.2.0-rc..1", "0.2.0-", "0.2.0-rc.1.", "0.2.0+b..1"])("compareVersions rejects %p", (v) => {
  expect(isVersion(v)).toBe(false);
  expect(compareVersions(v, "1.0.0")).toBeUndefined();
});

test.each(["0.2.0", "v0.2.0", "0.2.0-rc.1", "0.2.0-x-y.2", "0.2.0+build.5", "0.2.0-rc.1+b-1"])("isVersion accepts %p", (v) => {
  expect(isVersion(v)).toBe(true);
});

test("staleNotice speaks only when the binary is older than the plugin", () => {
  expect(staleNotice("0.1.0", "0.2.0")).toStartWith(
    "The pairtty binary (0.1.0) is older than the pairtty plugin (0.2.0). Ask the user whether to run `pairtty update`; run it only when they say yes, and tell them what it printed.",
  );
  expect(staleNotice("0.1.0", "0.2.0")).not.toContain("\n");
  expect(staleNotice("0.2.0", "0.1.0")).toBeUndefined();
  expect(staleNotice("0.1.0", "0.1.0")).toBeUndefined();
  expect(staleNotice("0.1.0", undefined)).toBeUndefined();
  expect(staleNotice("0.1.0", "garbage")).toBeUndefined();
});

const dir = mkdtempSync(join(tmpdir(), "pairtty-version-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const write = (rel: string, json: unknown) => {
  mkdirSync(join(dir, rel, ".."), { recursive: true });
  writeFileSync(join(dir, rel), JSON.stringify(json));
};

test("pluginVersion reads the plugin root first, then the highest installed pairtty entry", () => {
  write("root/.claude-plugin/plugin.json", { name: "pairtty", version: "0.3.0" });
  write("other/.claude-plugin/plugin.json", { name: "something-else", version: "9.0.0" });
  write("cache/installed_plugins.json", {
    version: 2,
    plugins: {
      "pairtty@pairtty": [{ version: "0.2.0" }, { version: "0.10.0" }],
      "pairtty-not@x": [{ version: "5.0.0" }],
      "other@x": [{ version: "7.0.0" }],
    },
  });
  const cache = join(dir, "cache");
  expect(pluginVersion({ PAIRTTY_PLUGIN_ROOT: join(dir, "root"), CLAUDE_CODE_PLUGIN_CACHE_DIR: cache })).toBe("0.3.0");
  expect(pluginVersion({ PAIRTTY_PLUGIN_ROOT: join(dir, "other"), CLAUDE_CODE_PLUGIN_CACHE_DIR: cache })).toBe("0.10.0");
  expect(pluginVersion({ CLAUDE_CODE_PLUGIN_CACHE_DIR: cache })).toBe("0.10.0");
  expect(pluginVersion({ CLAUDE_CODE_PLUGIN_CACHE_DIR: join(dir, "missing") })).toBeUndefined();
});
