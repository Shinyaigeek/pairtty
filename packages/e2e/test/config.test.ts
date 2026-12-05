import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync } from "node:fs";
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
  expect(t.cli(["config"]).out).toBe(`${path}\nok: no file, so the defaults; 24 of 24 built-in components on; never opens a viewer\n`);
  config(t, RISK);
  expect(t.cli(["config"]).out).toBe(`${path}\nok: 22 of 24 built-in components on (off: Callout, Image); custom: Risk; never opens a viewer\n`);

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

const STACK_TRACE = /^\s+at .*:\d+:\d+\)?$|^Bun v\d/m;

test("pairtty config says where the viewer opens and how the store prunes", () => {
  const t = box.current;
  const summary = (toml: string) => {
    config(t, toml);
    return t.cli(["config"]).out.split("\n")[1];
  };
  expect(summary(`[viewer]\nopen = "pane"\n`)).toBe(
    "ok: 24 of 24 built-in components on; opens a viewer in a new pane of the agent's multiplexer (right) when none shows its session",
  );
  expect(summary(`[viewer]\nopen = "tmux"\ndirection = "down"\n`)).toBe(
    "ok: 24 of 24 built-in components on; opens a viewer in a new tmux pane (down) when none shows its session",
  );
  expect(summary(`[viewer]\ntheme = "light"\n[store]\nprune = "12h"\n`)).toBe(
    "ok: 24 of 24 built-in components on; never opens a viewer; light theme; prunes what is idle for 12h",
  );
  expect(summary(`[store]\nprune = false\n`)).toBe("ok: 24 of 24 built-in components on; never opens a viewer; never prunes on its own");
});

for (const value of [`"soon"`, "5", "true"]) {
  test(`store.prune = ${value} is a config error that says what it takes`, () => {
    const t = box.current;
    const path = config(t, `[store]\nprune = ${value}\n`);
    const r = t.cli(["config"]);
    expect(r.code).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toBe(`pairtty: ${path}: store.prune: must be false or a duration like "30m", "12h" or "7d"\n`);
  });
}

test("a config file that is not TOML stops config, show and guide with the file named, and stores nothing", () => {
  const t = box.current;
  const path = config(t, "this is = = not toml\n");
  for (const r of [t.cli(["config"]), t.cli(["show"], { stdin: `root = Text("x")` }), t.cli(["guide"])]) {
    expect(r.code).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toStartWith(`pairtty: ${path}: not valid TOML: `);
    expect(r.err).not.toMatch(STACK_TRACE);
  }
  expect(t.sessions()).toEqual([]);
});

test("a config path that cannot be read as a file is an error naming why", () => {
  const t = box.current;
  const path = join(t.home, "config.toml");
  mkdirSync(path);
  const r = t.cli(["config"]);
  expect(r.code).toBe(1);
  expect(r.err).toBe(`pairtty: ${path}: cannot read: EISDIR\n`);
  const show = t.cli(["show"], { stdin: `root = Text("x")` });
  expect(show.code).toBe(1);
  expect(show.err).toBe(`pairtty: ${path}: cannot read: EISDIR\n`);
  expect(t.sessions()).toEqual([]);
});

const define = (args: string, body: string, example = `root = Note("x")`) => `
[[components.define]]
name = "Note"
description = "A note."
args = [${args}]
body = '''${body}'''
example = '${example}'
`;

const DEFINE_ERRORS: [string, string, string][] = [
  [
    "a required argument after an optional one",
    define(`{ name = "a", type = "string", optional = true }, { name = "b", type = "string" }`, "Callout(a, b)"),
    "components.define[0].args[1]: a required argument cannot follow an optional one, because arguments are positional",
  ],
  [
    "an argument name used twice",
    define(`{ name = "a", type = "string" }, { name = "a", type = "string" }`, "Callout(a)"),
    "components.define[0].args[1].name: `a` is used twice",
  ],
  ["a body that calls itself", define(`{ name = "a", type = "string" }`, "Note(a)"), "components.define[0].body: `Note` calls itself (Note -> Note)"],
];

for (const [what, toml, message] of DEFINE_ERRORS) {
  test(`a custom component with ${what} is a config error`, () => {
    const t = box.current;
    const path = config(t, toml);
    const r = t.cli(["config"]);
    expect(r.code).toBe(1);
    expect(r.err).toBe(`pairtty: ${path}: ${message}\n`);
  });
}

const NOTE = define(
  `{ name = "text", type = "string" }, { name = "below", type = "any", optional = true }`,
  `Stack([Callout(text, "warn"), Text("text and below stay as written inside a string"), below])`,
);

test("a custom component called with too many or too few arguments is rejected on its line", () => {
  const t = box.current;
  config(t, NOTE);
  const many = t.cli(["show"], { stdin: `root = Stack([n])\nn = Note("a", null, "c")` });
  expect(many.code).toBe(1);
  expect(many.err).toBe("<stdin>:2: Note takes 2 arg(s), got 3\n");
  const few = t.cli(["show"], { stdin: `root = Stack([n])\nn = Note()` });
  expect(few.code).toBe(1);
  expect(few.err).toBe("<stdin>:2: Note: missing required argument `text`\n");
  expect(t.sessions()).toEqual([]);
});

test("a custom component's arguments may hold commas, brackets, comments and nested calls", async () => {
  const t = box.current;
  config(t, NOTE);
  t.show({
    source: `root = Stack([n])
n = Note("one, (two] and # three", // why this note
  Stack([Text("nested child"), k]))
k = Note("a note inside a note")`,
  });
  const s = await t.viewer().until("a note inside a note");
  expect(s).toContain("one, (two] and # three");
  expect(s).toContain("nested child");
  expect(s).toContain("text and below stay as written inside a string");
  expect(s).not.toContain("why this note");
});

test("guide drops its example program when the config turns off a component the example uses", () => {
  const t = box.current;
  expect(t.cli(["guide"]).out).toContain(`head = Heading("Deploy plan")`);
  config(t, `[components]\nexclude = ["Steps"]\n`);
  const r = t.cli(["guide"]);
  expect(r.code).toBe(0);
  expect(r.out).not.toContain("Deploy plan");
  expect(r.out).not.toMatch(/^ {2}Steps\(/m);
  expect(r.out).toMatch(/^ {2}Choice\(/m);
});

test("a herdr that prints no pane id is reported with what it printed, and the doc is stored", () => {
  const t = box.current;
  config(t, HERDR);
  const bin = t.file("herdr", "#!/bin/sh\necho splitting the pane\n");
  chmodSync(bin, 0o755);
  const r = t.cli(["show"], { stdin: `root = Text("x")`, env: inHerdr(bin) });
  expect(r.code).toBe(0);
  expect(r.out).toMatch(
    /^stored \S+ but no viewer shows this session and pairtty could not open one in herdr: herdr pane split printed no pane id: splitting the pane \(run `pairtty view` in a pane to see it\)\n$/,
  );
  expect(docs(t)).toHaveLength(1);
});

test("a herdr binary that is not there is reported by show and by render_ui, and the doc is stored", async () => {
  const t = box.current;
  config(t, HERDR);
  const bin = join(t.home, "no-herdr-here");
  const r = t.cli(["show"], { stdin: `root = Text("x")`, env: inHerdr(bin) });
  expect(r.code).toBe(0);
  expect(r.out).toContain(`pairtty could not open one in herdr: cannot run ${bin}: ENOENT`);
  expect(r.err).not.toMatch(STACK_TRACE);
  const m = await t.mcp({ env: inHerdr(bin) }).tool("render_ui", { source: `root = Text("y")` });
  expect(m.isError).toBe(false);
  expect(m.text).toContain(`No viewer shows this session and pairtty could not open one in herdr (cannot run ${bin}: ENOENT`);
  expect(m.text).toContain("Do not say a pane was opened.");
  expect(docs(t)).toHaveLength(2);
});
