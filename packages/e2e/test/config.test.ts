import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, useSandbox, type Sandbox } from "../src/harness.ts";

const box = useSandbox();

const RISK = `
[components]
exclude = ["Image", "Callout"]

[[components.define]]
name = "Risk"
description = "A risk the user should weigh, with how bad it is."
args = [
  { name = "text", type = "string", description = "what can go wrong" },
  { name = "severity", type = '"warn" | "error"', optional = true },
]
body = '''
Callout(text,
  severity)'''
example = 'root = Risk("The migration locks the users table", "error")'
`;

const HERDR = `
[viewer]
open = "herdr"
direction = "right"
ratio = 0.4
`;

const docs = (t: Sandbox) => {
  const dir = join(t.home, "agent-a", "docs");
  return existsSync(dir) ? readdirSync(dir) : [];
};

const config = (t: Sandbox, toml: string) => t.file("config.toml", toml);

test("show renders a custom component from the config in the viewer", async () => {
  const t = box.current;
  config(t, RISK);
  t.show({ source: `root = Stack([risk])\nrisk = Risk("The migration locks the users table", "error")` });
  await t.viewer().until("The migration locks the users table");
});

test("a turned-off component is rejected with the config file named, and nothing is stored", () => {
  const t = box.current;
  const path = config(t, RISK);
  const r = t.cli(["show"], { stdin: `root = Stack([a, warn])\na = Text("x")\nwarn = Callout("careful", "warn")` });
  expect(r.code).toBe(1);
  expect(r.err).toBe(`<stdin>:3: \`Callout\` is turned off in ${path}; run \`pairtty guide\` for the list\n`);
  expect(t.sessions()).toEqual([]);
});

test("guide lists only the components the config leaves on, then the custom ones", () => {
  const t = box.current;
  config(t, RISK);
  const r = t.cli(["guide"]);
  expect(r.code).toBe(0);
  expect(r.out).not.toMatch(/^ {2}(Image|Callout)\(/m);
  expect(r.out).toMatch(/^ {2}Text\(/m);
  expect(r.out).toContain("### Custom\n  Risk(text, severity?)\n    A risk the user should weigh, with how bad it is.\n    text: string. what can go wrong\n");
});

test("pairtty config prints the path and what it turns on, or each error with its key path and exit 1", () => {
  const t = box.current;
  const path = join(t.home, "config.toml");
  expect(t.cli(["config"]).out).toBe(`${path}\nok: no file, so the defaults; 23 of 23 built-in components on; never opens a viewer\n`);
  config(t, RISK);
  expect(t.cli(["config"]).out).toBe(`${path}\nok: 21 of 23 built-in components on (off: Callout, Image); custom: Risk; never opens a viewer\n`);

  config(t, `[components]\nexclude = ["Imgae"]\n[viewer]\nopen = "screen"\nsize = 3\n`);
  const r = t.cli(["config"]);
  expect(r.code).toBe(1);
  expect(r.err.split("\n").filter(Boolean)).toEqual([
    `pairtty: ${path}: viewer.open: Invalid option: expected one of "never"|"pane"|"herdr"|"tmux"|"zellij"|"wezterm"|"kitty"`,
    `pairtty: ${path}: viewer.size: unknown key`,
    `pairtty: ${path}: components.exclude[0]: unknown component \`Imgae\` (did you mean Image?)`,
  ]);
  const show = t.cli(["show"], { stdin: `root = Text("x")` });
  expect(show.code).toBe(1);
  expect(show.err).toContain(`${path}: viewer.open`);
  expect(t.sessions()).toEqual([]);
});

test("a custom component whose example does not validate is a config error naming it", () => {
  const t = box.current;
  config(t, RISK.replace(`"error")'`, `"fatal")'`));
  const r = t.cli(["config"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("components.define[0].example: the example for Risk does not validate");
});

test("render_ui and get_ui_guide follow the config, and edits apply without restarting the server", async () => {
  const t = box.current;
  const m = t.mcp();
  expect((await m.tool("get_ui_guide")).text).toMatch(/^ {2}Image\(/m);
  expect((await m.tool("render_ui", { source: `root = Callout("x")` })).isError).toBe(false);

  config(t, RISK);
  const guide = await m.tool("get_ui_guide");
  expect(guide.text).toBe(t.cli(["guide"]).out);
  expect(guide.text).not.toMatch(/^ {2}Image\(/m);
  const off = await m.tool("render_ui", { source: `root = Callout("x")` });
  expect(off.isError).toBe(true);
  expect(off.text).toContain("line 1: `Callout` is turned off");
  const risk = await m.tool("render_ui", { source: `root = Stack([risk])\nrisk = Risk("locks the table")` });
  expect(risk.isError).toBe(false);
  expect(risk.text).toContain("Statement ids: root, risk");

  config(t, `[viewer]\nopen = "sometimes"\n`);
  const broken = await m.tool("render_ui", { source: `root = Text("x")` });
  expect(broken.isError).toBe(true);
  expect(broken.text).toContain("viewer.open");
});

test("the MCP instructions say pairtty never opens a pane, unless the config has it open one in herdr", async () => {
  const t = box.current;
  const init = async () => (await t.mcp().request("initialize", { protocolVersion: "2025-06-18", capabilities: {} })).result.instructions as string;
  expect(await init()).toContain("pairtty never opens one");
  config(t, HERDR);
  const herdr = await init();
  expect(herdr).not.toContain("never opens");
  expect(herdr).toContain("Say a pane was opened only when render_ui reports that pairtty opened one");
});

const inHerdr = (bin: string) => ({ HERDR_PANE_ID: "w1:p1", HERDR_BIN_PATH: bin });

test("with open = herdr and no viewer, show splits the agent's pane and runs a viewer pinned to its session", async () => {
  const t = box.current;
  config(t, HERDR);
  const herdr = t.fakeHerdr();
  const r = t.cli(["show"], { stdin: `root = Text("opened for you")`, env: inHerdr(herdr.bin) });
  expect(r.code).toBe(0);
  expect(r.out).toMatch(/^stored \S+ and opened a viewer in a new herdr pane w1:p2\n$/);

  const [split, run, ...more] = herdr.calls();
  expect(split).toEqual(["pane", "split", "w1:p1", "--direction", "right", "--ratio", "0.4", "--no-focus", "--cwd", ROOT, "--env", `PAIRTTY_HOME=${t.home}`]);
  expect(run!.slice(0, 3)).toEqual(["pane", "run", "w1:p2"]);
  expect(run![3]).toEndWith(" view --session agent-a");
  expect(more).toEqual([]);
  await herdr.pane("w1:p2").until("opened for you");
});

test("a second render while the opened viewer starts does not open another pane", () => {
  const t = box.current;
  config(t, HERDR);
  const herdr = t.fakeHerdr({ stall: true });
  t.cli(["show"], { stdin: `root = Text("one")`, env: inHerdr(herdr.bin) });
  const again = t.cli(["show"], { stdin: `root = Text("two")`, env: inHerdr(herdr.bin) });
  expect(again.out).toContain("the viewer pane pairtty opened in herdr a moment ago is starting");
  expect(herdr.calls().filter((c) => c[1] === "split")).toHaveLength(1);
  expect(docs(t)).toHaveLength(2);
});

test("with a viewer already running, show opens nothing", async () => {
  const t = box.current;
  config(t, HERDR);
  const herdr = t.fakeHerdr();
  const v = t.viewer();
  await v.until("No document yet");
  const r = t.cli(["show"], { stdin: `root = Text("already open")`, env: inHerdr(herdr.bin) });
  expect(r.out).toContain("in the open viewer");
  await v.until("already open");
  expect(herdr.calls()).toEqual([]);
});

test("with open = herdr and a viewer on another session, show opens a pane pinned to its own session", async () => {
  const t = box.current;
  config(t, HERDR);
  const herdr = t.fakeHerdr();
  const other = t.viewer({ args: ["--session", "other"], env: { PAIRTTY_SESSION: undefined } });
  await other.until("No document yet");
  const r = t.cli(["show"], { stdin: `root = Text("a pane of its own")`, env: inHerdr(herdr.bin) });
  expect(r.out).toMatch(/^stored \S+ and opened a viewer in a new herdr pane w1:p2\n$/);
  const [split, run, ...more] = herdr.calls();
  expect(split!.slice(0, 3)).toEqual(["pane", "split", "w1:p1"]);
  expect(run![3]).toEndWith(" view --session agent-a");
  expect(more).toEqual([]);
  await herdr.pane("w1:p2").until("a pane of its own");
});

test("outside herdr, open = herdr changes nothing", () => {
  const t = box.current;
  config(t, HERDR);
  const herdr = t.fakeHerdr();
  const r = t.cli(["show"], { stdin: `root = Text("x")`, env: { HERDR_BIN_PATH: herdr.bin } });
  expect(r.out).toContain("no viewer is open (run `pairtty view` in a pane to see it)");
  expect(herdr.calls()).toEqual([]);
});

test("when herdr fails, the doc is still stored, the reason is reported, and the next render tries again", () => {
  const t = box.current;
  config(t, HERDR);
  const herdr = t.fakeHerdr({ fail: true });
  const r = t.cli(["show"], { stdin: `root = Text("x")`, env: inHerdr(herdr.bin) });
  expect(r.code).toBe(0);
  expect(r.out).toContain("pairtty could not open one in herdr: herdr pane split exited 1: pane not found");
  expect(docs(t)).toHaveLength(1);
  t.cli(["show"], { stdin: `root = Text("x")`, env: inHerdr(herdr.bin) });
  expect(herdr.calls()).toHaveLength(2);
});

test("render_ui says when it opened a viewer pane in herdr", async () => {
  const t = box.current;
  config(t, HERDR);
  const herdr = t.fakeHerdr();
  const r = await t.mcp({ env: inHerdr(herdr.bin) }).tool("render_ui", { source: `root = Text("via mcp")` });
  expect(r.text).toContain("pairtty opened one in a new herdr pane (w1:p2)");
  await herdr.pane("w1:p2").until("via mcp");
});
