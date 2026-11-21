import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { example, PAIRTTY, ROOT, useSandbox, type Env, type Pane, type Sandbox, type Viewer } from "../src/harness.ts";

const box = useSandbox();

const A_DOC = `title = "Doc of A"
root = Text("Words of A")`;
const B_DOC = `title = "Doc of B"
root = Stack([note, pick])
note = Text("Words of B")
pick = Choice("Pick for B", ["left", "right"])`;
const SRC = `root = Stack([pick])
pick = Choice("ok?", ["y", "n"])`;

const agent = (vars: { PAIRTTY_SESSION?: string; HERDR_PANE_ID?: string; TMUX_PANE?: string; WEZTERM_PANE?: string }): Env => ({
  PAIRTTY_SESSION: undefined,
  HERDR_PANE_ID: undefined,
  TMUX_PANE: undefined,
  ...vars,
});

const showAs = (t: Sandbox, vars: Parameters<typeof agent>[0], extra: string[] = []) => t.cli(["show", ...extra, "-"], { stdin: SRC, env: agent(vars) });
const unpinned = (t: Sandbox, opts: { cols?: number; rows?: number } = {}) => t.viewer({ ...opts, env: { PAIRTTY_SESSION: undefined } });
const viewerSessions = (t: Sandbox) => t.viewers().map((v) => v.session);

async function until(what: string, check: () => boolean) {
  const end = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(25);
  }
}

/**
 * Stands in for Claude Code, whose comm is `claude`. It forwards TERM so the sandbox's kill reaches the
 * command, and hands its stdin over through fd 3 because sh gives a background command /dev/null.
 */
function fakeClaude(t: Sandbox): string {
  const bin = t.file("bin/claude", `#!/bin/sh\nexec 3<&0\n"$@" <&3 3<&- &\ntrap 'kill $!' TERM\nwait $!\n`);
  chmodSync(bin, 0o755);
  return bin;
}

/** The runner may itself run under Claude Code; an orphaned show has no ancestor but init. */
async function showOrphaned(t: Sandbox) {
  const before = t.sessions().length;
  Bun.spawnSync(["sh", "-c", '("$@" show "$0" >/dev/null 2>&1 &)', t.file("doc.oui", SRC), ...PAIRTTY], { env: { ...t.env, ...agent({}) }, cwd: ROOT });
  await until("the orphaned show", () => t.sessions().length > before);
}

async function untilFeedback(t: Sandbox, session: string): Promise<any[]> {
  const end = Date.now() + 5000;
  for (;;) {
    const items = t.feedback(session);
    if (items.length) return items;
    if (Date.now() > end) throw new Error(`no feedback in session ${session}`);
    await Bun.sleep(25);
  }
}

async function ask(v: Pane, text: string) {
  v.keys("a");
  await v.until("[Cancel]");
  v.type(text);
  await v.until(text);
  v.keys("Enter");
}

test("another session's doc only badges the header, and the viewer stays on its own", async () => {
  const t = box.current;
  t.show({ source: A_DOC });
  const v = t.viewer();
  await v.until("Words of A");
  const other = t.show({ source: B_DOC }, { session: "agent-b", title: "From agent B" });
  expect(other.out).toContain("open viewer is on agent-a");
  const s = await v.until("● 1");
  expect(s).toContain("Words of A");
  expect(s).not.toContain("Words of B");
  expect(s).not.toContain("From agent B");
  expect(viewerSessions(t)).toEqual(["agent-a"]);
});

test("the badge counts every other session that drew", async () => {
  const t = box.current;
  t.show({ source: A_DOC });
  const v = t.viewer();
  await v.until("Words of A");
  t.show({ source: B_DOC }, { session: "agent-b" });
  await v.until("● 1");
  t.show({ source: B_DOC }, { session: "agent-c" });
  expect(await v.until("● 2")).toContain("Words of A");
});

test("the badge and the [⇄ button still work in a 40-column pane", async () => {
  const t = box.current;
  t.show({ source: A_DOC });
  const v = t.viewer({ cols: 40, rows: 20 });
  await v.until("Words of A");
  t.show({ source: B_DOC }, { session: "agent-b" });
  await v.until("● 1");
  v.click("[⇄");
  await v.until("Words of B");
});

test("s switches to the session with the new doc, clears the badge, and the viewer counts as showing it", async () => {
  const t = box.current;
  t.show({ source: A_DOC });
  const v = t.viewer();
  await v.until("Words of A");
  t.show({ source: B_DOC }, { session: "agent-b", title: "From agent B" });
  await v.until("● 1");
  v.keys("s");
  const s = await v.until("From agent B");
  expect(s).toContain("Words of B");
  expect(s).toContain("agent-b");
  expect(s).not.toContain("● 1");
  expect(s).not.toContain("Words of A");
  expect(viewerSessions(t)).toEqual(["agent-b"]);
  expect(t.show({ file: example("code") }, { session: "agent-b" }).out).toMatch(/shown .* in the open viewer/);
  expect(t.show({ source: A_DOC }).out).toContain("open viewer is on agent-b");
});

test("clicking the [⇄ button switches to the session with the new doc and back", async () => {
  const t = box.current;
  t.show({ source: A_DOC });
  const v = t.viewer();
  await v.until("Words of A");
  t.show({ source: B_DOC }, { session: "agent-b" });
  await v.until("● 1");
  v.click("[⇄");
  let s = await v.until("Words of B");
  expect(s).toContain("agent-b");
  expect(s).not.toContain("● 1");
  v.click("[⇄");
  s = await v.until("Words of A");
  expect(s).toContain("agent-a");
  expect(viewerSessions(t)).toEqual(["agent-a"]);
});

test("an unpinned viewer opens on the session that drew last, and stays there when another draws", async () => {
  const t = box.current;
  t.show({ file: example("layout") }, { session: "s-old" });
  t.show({ file: example("interactive") }, { session: "s-new" });
  const v = unpinned(t);
  expect(await v.until("Pick a database")).toContain("s-new");
  t.show({ file: example("charts") }, { session: "s-old" });
  const s = await v.until("● 1");
  expect(s).toContain("Pick a database");
  expect(s).toContain("s-new");
  v.keys("s");
  const moved = await v.until((x) => x.includes("s-old") && !x.includes("Pick a database"));
  expect(moved).toContain("Charts");
  expect(moved).not.toContain("● 1");
  v.keys("q");
  expect(await v.exit()).toBe(0);
  expect(viewerSessions(t)).toEqual([]);
});

test("an unpinned viewer with nothing stored yet shows the first doc any session draws", async () => {
  const t = box.current;
  const v = unpinned(t);
  await v.until("No document yet");
  t.show({ source: B_DOC }, { session: "agent-b" });
  expect(await v.until("Words of B")).toContain("agent-b");
});

test("a viewer pinned with --session opens there even though another session drew later, and follows only that session", async () => {
  const t = box.current;
  t.show({ source: A_DOC }, { session: "pinned" });
  t.show({ source: B_DOC }, { session: "newer" });
  const v = t.viewer({ args: ["--session", "pinned"], env: { PAIRTTY_SESSION: undefined } });
  const s = await v.until("Words of A");
  expect(s).toContain("pinned");
  expect(viewerSessions(t)).toEqual(["pinned"]);

  t.show({ source: `root = Text("Second of pinned")` }, { session: "pinned" });
  await v.until("Second of pinned");
  t.show({ source: `root = Text("Second of newer")` }, { session: "newer" });
  expect(await v.until("● 1")).toContain("Second of pinned");
});

test("a viewer pinned on an empty session waits for that session, not for others", async () => {
  const t = box.current;
  const v = t.viewer({ args: ["--session", "mine"], env: { PAIRTTY_SESSION: undefined } });
  await v.until("No document yet");
  t.show({ source: B_DOC }, { session: "other" });
  expect(await v.until("● 1", 3000)).toContain("No document yet");
  t.show({ source: A_DOC }, { session: "mine" });
  await v.until("Words of A");
});

test("another session's first doc badges a viewer that opened before any session had drawn", async () => {
  const t = box.current;
  const v = t.viewer({ args: ["--session", "mine"], env: { PAIRTTY_SESSION: undefined } });
  await v.until("No document yet");
  t.show({ source: B_DOC }, { session: "other" });
  await v.until("● 1", 3000);
});

test("feedback goes to the session on screen, and the other agent gets none of it", async () => {
  const t = box.current;
  t.show({ source: A_DOC });
  const v = t.viewer();
  await v.until("Words of A");
  t.show({ source: B_DOC }, { session: "agent-b" });
  await v.until("● 1");
  v.keys("s");
  await v.until("Words of B");

  await ask(v, "B から");
  expect(await untilFeedback(t, "agent-b")).toMatchObject([{ kind: "ask", text: "B から" }]);
  expect(t.feedback()).toEqual([]);

  v.click("( ) right");
  await v.until("(•) right");
  v.click("[Send]", { below: "Pick for B" });
  expect(await untilFeedback(t, "agent-b")).toMatchObject([{ kind: "choice", statementId: "pick", value: ["right"] }]);
  expect(t.cli(["feedback", "--wait", "--timeout", "0.2"]).code).toBe(2);

  v.click("[⇄");
  await v.until("Words of A");
  await ask(v, "A へ");
  expect(await untilFeedback(t, "agent-a")).toMatchObject([{ kind: "ask", text: "A へ" }]);
  expect(t.feedback("agent-b")).toEqual([]);
});

test("the header labels the session with the agent's directory and pane, for the CLI and the MCP server alike", async () => {
  const t = box.current;
  showAs(t, { HERDR_PANE_ID: "w5:p9" });
  const mcp = t.mcp({ env: agent({ HERDR_PANE_ID: "w5:p9" }) });
  const r = await mcp.tool("render_ui", { source: `root = Text("Drawn over MCP")` });
  expect(r.isError).toBe(false);
  expect(t.sessions()).toEqual(["w5_p9"]);

  const v = unpinned(t, { cols: 120 });
  expect(await v.until("Drawn over MCP")).toContain(`[⇄ ${basename(ROOT)} · w5_p9]`);
});

test("an agent's session is named after its herdr pane, then its tmux pane, then its WezTerm pane, then default", async () => {
  const t = box.current;
  showAs(t, { HERDR_PANE_ID: "w2:p1C", TMUX_PANE: "%3" });
  expect(t.sessions()).toEqual(["w2_p1C"]);
  showAs(t, { TMUX_PANE: "%3", WEZTERM_PANE: "7" });
  expect(t.sessions()).toEqual(["_3", "w2_p1C"]);
  showAs(t, { WEZTERM_PANE: "7" });
  expect(t.sessions()).toEqual(["7", "_3", "w2_p1C"]);
  await showOrphaned(t);
  expect(t.sessions()).toEqual(["7", "_3", "default", "w2_p1C"]);
});

test("outside a pane, the CLI and the MCP server under one Claude Code share its session, and another Claude Code gets its own", async () => {
  const t = box.current;
  const claude = fakeClaude(t);
  const out = join(t.home, "cli.out");
  const script = 'out=$1; shift; "$@" show "$0" >"$out" && "$@" feedback --wait --timeout 10 >>"$out" && exec "$@" mcp';
  const mcp = t.mcp({ env: agent({}), cmd: [claude, "sh", "-c", script, t.file("doc.oui", SRC), out, ...PAIRTTY] });
  const name = `claude-${mcp.pid}`;
  await until(name, () => t.sessions().includes(name));
  t.appendFeedback(name, { docId: "d", statementId: "pick", kind: "choice", value: ["y"], at: "t" });
  expect((await mcp.tool("render_ui", { source: `root = Text("Drawn over MCP")` })).isError).toBe(false);
  expect(t.docIds(name)).toHaveLength(2);
  expect(readFileSync(out, "utf8")).toContain(`"value":["y"]`);

  const other = t.mcp({ env: agent({}), cmd: [claude, ...PAIRTTY, "mcp"] });
  expect((await other.tool("render_ui", { source: `root = Text("Another agent")` })).isError).toBe(false);
  expect(t.sessions()).toEqual([name, `claude-${other.pid}`].sort());
});

test("PAIRTTY_SESSION beats the pane, and --session beats both", () => {
  const t = box.current;
  showAs(t, { HERDR_PANE_ID: "w2:p1C", PAIRTTY_SESSION: "mine" });
  expect(t.sessions()).toEqual(["mine"]);
  showAs(t, { HERDR_PANE_ID: "w2:p1C", PAIRTTY_SESSION: "mine" }, ["--session", "flag"]);
  expect(t.sessions()).toEqual(["flag", "mine"]);
});

test("each agent reads only its own session's feedback", () => {
  const t = box.current;
  showAs(t, { PAIRTTY_SESSION: "a" });
  showAs(t, { PAIRTTY_SESSION: "b" });
  t.appendFeedback("b", { docId: "d", statementId: "pick", kind: "choice", value: ["y"], at: "t" });
  expect(t.cli(["feedback"], { env: agent({ PAIRTTY_SESSION: "a" }) }).out).toBe("");
  expect(JSON.parse(t.cli(["feedback"], { env: agent({ PAIRTTY_SESSION: "b" }) }).out).value).toEqual(["y"]);
  expect(t.cli(["feedback", "--wait", "--timeout", "0.2"], { env: agent({ PAIRTTY_SESSION: "a" }) }).code).toBe(2);
});

test("clear empties only the calling agent's session", () => {
  const t = box.current;
  showAs(t, { PAIRTTY_SESSION: "a" });
  showAs(t, { PAIRTTY_SESSION: "b" });
  expect(t.cli(["clear"], { env: agent({ PAIRTTY_SESSION: "a" }) }).out).toContain("cleared session a");
  expect(t.sessions()).toEqual(["b"]);
});

test("the session that drew most recently is the one an unpinned viewer opens, and a session with no docs never is", async () => {
  const t = box.current;
  const opensOn = async (landmark: string): Promise<Viewer> => {
    const v = unpinned(t);
    await v.until(landmark);
    return v;
  };
  t.show({ source: `root = Text("Words of old")` }, { session: "old" });
  t.show({ source: `root = Text("Words of new")` }, { session: "new" });
  mkdirSync(join(t.home, "empty", "docs"), { recursive: true });
  let v = await opensOn("Words of new");
  v.keys("q");
  await v.exit();

  t.show({ source: `root = Text("Old again")` }, { session: "old" });
  v = await opensOn("Old again");
  v.keys("q");
  await v.exit();
});

test("show tells the agent whether the open viewer is on its session, another one, or none", async () => {
  const t = box.current;
  expect(showAs(t, { PAIRTTY_SESSION: "a" }).out).toContain("no viewer is open");
  const v = t.viewer({ args: ["--session", "a"], env: { PAIRTTY_SESSION: undefined } });
  await v.until("ok?");
  expect(showAs(t, { PAIRTTY_SESSION: "a" }).out).toContain("in the open viewer");
  expect(showAs(t, { PAIRTTY_SESSION: "b" }).out).toContain("the open viewer is on a");
});

test("two viewers pinned to two sessions each count as open for their own session", async () => {
  const t = box.current;
  const va = t.viewer({ args: ["--session", "a"], env: { PAIRTTY_SESSION: undefined } });
  const vb = t.viewer({ args: ["--session", "b"], env: { PAIRTTY_SESSION: undefined } });
  await va.until("No document yet");
  await vb.until("No document yet");
  expect(showAs(t, { PAIRTTY_SESSION: "a" }).out).toContain("in the open viewer");
  expect(showAs(t, { PAIRTTY_SESSION: "b" }).out).toContain("in the open viewer");
  expect(showAs(t, { PAIRTTY_SESSION: "c" }).out).toContain("the open viewers are on other sessions: a, b");
  await va.until("ok?");
  await vb.until("ok?");

  va.click("( ) y");
  await va.until("(•) y");
  va.click("[Send]", { below: "ok?" });
  expect(await untilFeedback(t, "a")).toMatchObject([{ kind: "choice", statementId: "pick", value: ["y"] }]);
  await ask(vb, "to b");
  expect(await untilFeedback(t, "b")).toMatchObject([{ kind: "ask", text: "to b" }]);
  expect(t.feedback("a")).toEqual([]);
  expect(t.feedback("c")).toEqual([]);
});

test("a session another viewer shows does not badge, until that viewer quits", async () => {
  const t = box.current;
  t.show({ source: A_DOC }, { session: "a" });
  const va = t.viewer({ args: ["--session", "a"], env: { PAIRTTY_SESSION: undefined } });
  const vb = t.viewer({ args: ["--session", "b"], env: { PAIRTTY_SESSION: undefined } });
  await va.until("Words of A");
  await vb.until("No document yet");
  t.show({ source: B_DOC }, { session: "b" });
  await vb.until("Words of B");
  await Bun.sleep(1500);
  const s = va.screen();
  expect(s).toContain("Words of A");
  expect(s).toContain("1/1");
  expect(s).not.toContain("●");

  vb.keys("q");
  expect(await vb.exit()).toBe(0);
  t.show({ source: `root = Text("B again")` }, { session: "b" });
  expect(await va.until("● 1")).toContain("Words of A");
});

test("show says no viewer is open when the viewer died without releasing its viewer file", async () => {
  const t = box.current;
  const v = t.viewer({ args: ["--session", "a"], env: { PAIRTTY_SESSION: undefined } });
  await v.until("No document yet");
  process.kill(t.viewers()[0]!.pid, "SIGKILL");
  await v.exit();
  expect(viewerSessions(t)).toEqual(["a"]);
  expect(showAs(t, { PAIRTTY_SESSION: "a" }).out).toContain("no viewer is open");
  expect(t.viewers()).toEqual([]);
});

test("a session name that could escape the state directory is rejected or kept inside it", () => {
  const t = box.current;
  for (const bad of ["..", "."]) expect(t.cli(["show", "--session", bad, "-"], { stdin: SRC }).code).not.toBe(0);
  expect(t.sessions()).toEqual([]);
  showAs(t, { HERDR_PANE_ID: "../x" });
  expect(t.sessions()).toEqual([".._x"]);
});
