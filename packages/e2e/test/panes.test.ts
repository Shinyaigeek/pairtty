import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Pane, PAIRTTY, ROOT, useSandbox, type Sandbox } from "../src/harness.ts";

const box = useSandbox();

const config = (t: Sandbox, open: string, more = "") => t.file("config.toml", `[viewer]\nopen = "${open}"\n${more}`);

/** Runs `pairtty show` as an agent inside a pane of the sandbox's tmux server, where tmux sets TMUX and TMUX_PANE. */
async function showInTmux(t: Sandbox, text: string) {
  const doc = t.file("doc.oui", `root = Text("${text}")`);
  const out = join(t.home, "show.out");
  const agent = t.pane(`env -u PAIRTTY_SESSION ${PAIRTTY.join(" ")} show ${doc} >${out} 2>&1; exec sleep 600`);
  const end = Date.now() + 15_000;
  while (!existsSync(out) || !readFileSync(out, "utf8").includes("\n")) {
    if (Date.now() > end) throw new Error("show did not finish in the tmux pane");
    await Bun.sleep(25);
  }
  const panes = t
    .tmux("list-panes", "-t", agent.name, "-F", "#{pane_id} #{pane_active} #{pane_left} #{pane_top} #{pane_width} #{pane_start_command}")
    .out.trim()
    .split("\n")
    .map((l) => {
      const [id, active, left, top, width, ...cmd] = l.split(" ");
      // Newer tmux prints pane_start_command inside double quotes; 3.0a prints it bare.
      return { id: id!, active: active === "1", left: Number(left), top: Number(top), width: Number(width), cmd: cmd.join(" ").replace(/^"(.*)"$/, "$1") };
    });
  return { out: readFileSync(out, "utf8"), agent: panes[0]!, opened: panes[1], count: panes.length };
}

test("with open = pane inside tmux, show splits the agent's tmux pane and the agent keeps focus", async () => {
  const t = box.current;
  config(t, "pane", "ratio = 0.4\n");
  const r = await showInTmux(t, "opened in tmux");
  const session = r.agent.id.replace("%", "_");
  expect(r.out).toMatch(new RegExp(`^stored \\S+ and opened a viewer in a new tmux pane ${r.opened!.id}\\n$`));
  expect(r.count).toBe(2);
  expect(r.opened!.left).toBeGreaterThan(r.agent.left);
  expect(r.opened!.width).toBe(32);
  expect(r.agent.active).toBe(true);
  expect(r.opened!.cmd).toContain(`env PAIRTTY_HOME=${t.home} `);
  expect(r.opened!.cmd).toEndWith(` view --session ${session}`);
  await new Pane(t, r.opened!.id).until("opened in tmux");
});

test("with open = tmux, direction = down and focus = true, the new pane goes below and takes focus", async () => {
  const t = box.current;
  config(t, "tmux", `direction = "down"\nfocus = true\n`);
  const r = await showInTmux(t, "below");
  expect(r.count).toBe(2);
  expect(r.opened!.top).toBeGreaterThan(r.agent.top);
  expect(r.opened!.active).toBe(true);
  await new Pane(t, r.opened!.id).until("below");
});

test("inside tmux, open = herdr opens nothing", async () => {
  const t = box.current;
  config(t, "herdr");
  const r = await showInTmux(t, "x");
  expect(r.out).toContain("no viewer is open");
  expect(r.count).toBe(1);
});

test("outside any multiplexer, open = pane reports no viewer and runs nothing", () => {
  const t = box.current;
  config(t, "pane");
  const mux = t.fakeMultiplexer();
  const bins = { PAIRTTY_TMUX_BIN: mux.bin, PAIRTTY_ZELLIJ_BIN: mux.bin, PAIRTTY_WEZTERM_BIN: mux.bin, PAIRTTY_KITTEN_BIN: mux.bin, HERDR_BIN_PATH: mux.bin };
  const r = t.cli(["show"], { stdin: `root = Text("x")`, env: bins });
  expect(r.out).toMatch(/^stored \S+ and no viewer is open/);
  expect(mux.calls()).toEqual([]);
});

const agentIn = (vars: Record<string, string>) => ({ PAIRTTY_SESSION: undefined, ...vars });

test("in WezTerm, show splits the agent's pane with wezterm cli, then gives focus back", async () => {
  const t = box.current;
  config(t, "pane", "ratio = 0.4\n");
  const mux = t.fakeMultiplexer({ printsId: true });
  const r = t.cli(["show"], { stdin: `root = Text("in wezterm")`, env: agentIn({ WEZTERM_PANE: "7", PAIRTTY_WEZTERM_BIN: mux.bin }) });
  expect(r.out).toMatch(/^stored \S+ and opened a viewer in a new wezterm pane 8\n$/);
  const [split, activate, ...more] = mux.calls();
  const dash = split!.indexOf("--");
  expect(split!.slice(0, dash + 3)).toEqual([
    "cli",
    "split-pane",
    "--pane-id",
    "7",
    "--right",
    "--percent",
    "40",
    "--cwd",
    ROOT,
    "--",
    "env",
    `PAIRTTY_HOME=${t.home}`,
  ]);
  expect(split!.slice(-3)).toEqual(["view", "--session", "7"]);
  expect(activate).toEqual(["cli", "activate-pane", "--pane-id", "7"]);
  expect(more).toEqual([]);
  await mux.pane("8").until("in wezterm");
});

test("in zellij, show opens a pane with zellij action and focuses the previous pane", async () => {
  const t = box.current;
  config(t, "zellij", `direction = "down"\nratio = 0.3\n`);
  const mux = t.fakeMultiplexer();
  const r = t.cli(["show"], { stdin: `root = Text("in zellij")`, env: agentIn({ ZELLIJ_PANE_ID: "3", PAIRTTY_ZELLIJ_BIN: mux.bin }) });
  expect(r.out).toMatch(/^stored \S+ and opened a viewer in a new zellij pane\n$/);
  const [split, back, ...more] = mux.calls();
  expect(split!.slice(0, 7)).toEqual(["action", "new-pane", "--direction", "down", "--cwd", ROOT, "--"]);
  expect(split!.slice(7, 9)).toEqual(["env", `PAIRTTY_HOME=${t.home}`]);
  expect(split!.slice(-3)).toEqual(["view", "--session", "3"]);
  expect(back).toEqual(["action", "focus-previous-pane"]);
  expect(more).toEqual([]);
  await mux.pane("8").until("in zellij");
});

test("in kitty, show launches a split next to the agent's window and keeps focus", async () => {
  const t = box.current;
  config(t, "pane", "ratio = 0.4\n");
  const mux = t.fakeMultiplexer({ printsId: true });
  const r = t.cli(["show"], { stdin: `root = Text("in kitty")`, env: agentIn({ KITTY_WINDOW_ID: "5", PAIRTTY_KITTEN_BIN: mux.bin }) });
  expect(r.out).toMatch(/^stored \S+ and opened a viewer in a new kitty pane 8\n$/);
  const [launch, ...more] = mux.calls();
  const dash = launch!.indexOf("--");
  expect(launch!.slice(0, dash + 3)).toEqual([
    "@",
    "launch",
    "--type=window",
    "--location=vsplit",
    "--cwd",
    ROOT,
    "--bias",
    "40",
    "--keep-focus",
    "--match",
    "window_id:5",
    "--next-to",
    "id:5",
    "--",
    "env",
    `PAIRTTY_HOME=${t.home}`,
  ]);
  expect(launch!.slice(-3)).toEqual(["view", "--session", "5"]);
  expect(more).toEqual([]);
  await mux.pane("8").until("in kitty");
});

test("inside tmux inside kitty, open = pane uses tmux, the inner one, and names the session after the tmux pane", () => {
  const t = box.current;
  config(t, "pane");
  const mux = t.fakeMultiplexer();
  const r = t.cli(["show"], {
    stdin: `root = Text("x")`,
    env: agentIn({ KITTY_WINDOW_ID: "5", TMUX_PANE: "%4", PAIRTTY_TMUX_BIN: mux.bin, PAIRTTY_KITTEN_BIN: mux.bin }),
  });
  expect(r.out).toContain("opened a viewer in a new tmux pane");
  const [split] = mux.calls();
  expect(split!.slice(0, 3)).toEqual(["split-window", "-t", "%4"]);
  expect(split!.at(-1)).toEndWith(" view --session _4");
});

test("when kitten fails, the message carries its stderr and the doc is stored", () => {
  const t = box.current;
  config(t, "kitty");
  const mux = t.fakeMultiplexer({ fail: "Error: Remote control is disabled. Add allow_remote_control to your kitty.conf" });
  const r = t.cli(["show"], { stdin: `root = Text("x")`, env: agentIn({ KITTY_WINDOW_ID: "5", PAIRTTY_KITTEN_BIN: mux.bin }) });
  expect(r.code).toBe(0);
  expect(r.out).toContain(
    "pairtty could not open one in kitty: kitten @ launch exited 1: Error: Remote control is disabled. Add allow_remote_control to your kitty.conf",
  );
  expect(t.docIds("5")).toHaveLength(1);
});
