import { expect, test } from "bun:test";
import { useSandbox } from "../src/harness.ts";

const box = useSandbox();
const NOTICE =
  /The pairtty binary \(\S+\) is older than the pairtty plugin \(99\.0\.0\)\. Ask the user whether to run `pairtty update`; run it only when they say yes\b[^\n]*/;
const STALE = new RegExp(`^${NOTICE.source}\\n`);

const plugin = (version: string) => ({
  PAIRTTY_PLUGIN_ROOT: box.current
    .file(`plugin-${version}/.claude-plugin/plugin.json`, JSON.stringify({ name: "pairtty", version }))
    .replace(/\/\.claude-plugin\/plugin\.json$/, ""),
});
const binary = () => box.current.cli(["--version"]).out.trim();

test("a plugin newer than the binary adds one update line to get_ui_guide and render_ui, after any errors, and nowhere else", async () => {
  const mcp = box.current.mcp({ env: plugin("99.0.0") });
  await mcp.request("initialize", {});
  const guide = await mcp.tool("get_ui_guide");
  expect(guide.text).toMatch(STALE);
  expect(guide.text.replace(STALE, "")).toStartWith("# ");
  const ok = await mcp.tool("render_ui", { source: 'root = Text("hi")' });
  expect(ok.text).toMatch(STALE);
  expect(ok.text.split("\n")[1]).toStartWith("Rendered doc ");
  const bad = await mcp.tool("render_ui", { source: "root = Txet()" });
  expect(bad).toMatchObject({ isError: true });
  expect(bad.text).toStartWith("pairtty rejected the program.");
  expect(bad.text.split("\n")[1]).toStartWith("line ");
  expect(bad.text).toMatch(new RegExp(`\\n${NOTICE.source}$`));
  expect((await mcp.tool("await_feedback", { timeout_s: 0 })).text).toBe("No feedback within 0s.");
});

test("a plugin at the binary's version adds nothing", async () => {
  const mcp = box.current.mcp({ env: plugin(binary()) });
  await mcp.request("initialize", {});
  expect((await mcp.tool("get_ui_guide")).text).not.toContain("pairtty update");
  expect((await mcp.tool("render_ui", { source: 'root = Text("hi")' })).text).toStartWith("Rendered doc ");
});

test("a server the plugin did not start ignores Claude Code's installed plugins", async () => {
  box.current.file(
    "claude-plugins/installed_plugins.json",
    JSON.stringify({ version: 2, plugins: { "pairtty@pairtty": [{ scope: "user", version: "99.0.0" }] } }),
  );
  const mcp = box.current.mcp();
  await mcp.request("initialize", {});
  expect((await mcp.tool("get_ui_guide")).text).not.toContain("pairtty update");
});

test("--version prints the plugin version from the plugin root or from Claude Code's installed plugins", () => {
  const v = binary();
  expect(v).toMatch(/^\d+\.\d+\.\d+$/);
  expect(box.current.cli(["--version"], { env: plugin("99.0.0") }).out).toBe(`${v}\nplugin 99.0.0 (newer; run pairtty update)\n`);
  box.current.file("claude-plugins/installed_plugins.json", JSON.stringify({ version: 2, plugins: { "pairtty@pairtty": [{ scope: "user", version: v }] } }));
  expect(box.current.cli(["--version"]).out).toBe(`${v}\nplugin ${v}\n`);
});

test("--version ranks a pre-release plugin below its release and above the release before it", () => {
  const v = binary();
  const [major, minor, patch] = v.split(".").map(Number) as [number, number, number];
  const next = `${major}.${minor}.${patch + 1}-rc.1`;
  expect(box.current.cli(["--version"], { env: plugin(`${v}-rc.1`) }).out).toBe(`${v}\nplugin ${v}-rc.1\n`);
  expect(box.current.cli(["--version"], { env: plugin(next) }).out).toBe(`${v}\nplugin ${next} (newer; run pairtty update)\n`);
});
