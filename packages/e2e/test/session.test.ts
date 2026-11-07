import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { appendFeedback, listSessions, session } from "@pairtty/store/store";
import type { DocId } from "@pairtty/store/types";
import { ROOT } from "../../ui/test/helpers.ts";

const home = mkdtempSync(join(tmpdir(), "pairtty-session-"));
const prevHome = process.env.PAIRTTY_HOME;
process.env.PAIRTTY_HOME = home;
afterAll(() => {
  process.env.PAIRTTY_HOME = prevHome;
  rmSync(home, { recursive: true, force: true });
});
beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
});

const SRC = `root = Stack([pick])\npick = Choice("ok?", ["y", "n"])`;
const AGENT_ENV = ["PAIRTTY_SESSION", "HERDR_PANE_ID", "TMUX_PANE"] as const;

/** Run the real CLI as an agent in a pane would, with only the given pane variables set. */
function cli(args: string[], vars: Partial<Record<(typeof AGENT_ENV)[number], string>> = {}, stdin = "") {
  const env: Record<string, string | undefined> = { ...process.env, PAIRTTY_HOME: home };
  for (const k of AGENT_ENV) delete env[k];
  Object.assign(env, vars);
  const r = Bun.spawnSync(["bun", join(ROOT, "packages/cli/src/cli.ts"), ...args], { env, stdin: new TextEncoder().encode(stdin), cwd: ROOT });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}
const show = (vars: Parameters<typeof cli>[1], extra: string[] = []) => cli(["show", ...extra, "-"], vars, SRC);
const names = () => listSessions().map((s) => s.name);

test("an agent's session is named after its herdr pane, then its tmux pane, then default", () => {
  show({ HERDR_PANE_ID: "w2:p1C", TMUX_PANE: "%3" });
  expect(names()).toEqual(["w2_p1C"]);
  show({ TMUX_PANE: "%3" });
  expect(names()).toEqual(["_3", "w2_p1C"]);
  show({});
  expect(names()).toEqual(["default", "_3", "w2_p1C"]);
});

test("PAIRTTY_SESSION beats the pane, and --session beats both", () => {
  show({ HERDR_PANE_ID: "w2:p1C", PAIRTTY_SESSION: "mine" });
  show({ HERDR_PANE_ID: "w2:p1C", PAIRTTY_SESSION: "mine" }, ["--session", "flag"]);
  expect(names().sort()).toEqual(["flag", "mine"]);
});

test("the CLI and the MCP server of one agent land in the same session", async () => {
  show({ HERDR_PANE_ID: "w5:p9" });
  const env: Record<string, string | undefined> = { ...process.env, PAIRTTY_HOME: home, HERDR_PANE_ID: "w5:p9" };
  for (const k of ["PAIRTTY_SESSION", "TMUX_PANE"]) delete env[k];
  const proc = Bun.spawn(["bun", join(ROOT, "packages/cli/src/cli.ts"), "mcp"], { stdin: "pipe", stdout: "pipe", env, cwd: ROOT });
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "render_ui", arguments: { source: SRC } } }) + "\n");
  proc.stdin.flush();
  const reader = proc.stdout.getReader();
  let buf = "";
  while (!buf.includes("\n")) buf += new TextDecoder().decode((await reader.read()).value);
  proc.kill();
  expect(JSON.parse(buf).result.content[0].text).toContain("Rendered doc");
  expect(names()).toEqual(["w5_p9"]);
  expect(listSessions()[0]!.label).toBe(`${basename(ROOT)} · w5_p9`);
});

test("each agent reads only its own session's feedback", () => {
  show({ PAIRTTY_SESSION: "a" });
  show({ PAIRTTY_SESSION: "b" });
  appendFeedback(session("b"), { docId: "d" as DocId, statementId: "pick" as never, kind: "choice", value: ["y"], at: "t" });
  expect(cli(["feedback"], { PAIRTTY_SESSION: "a" }).out).toBe("");
  expect(JSON.parse(cli(["feedback"], { PAIRTTY_SESSION: "b" }).out).value).toEqual(["y"]);
  expect(cli(["feedback", "--wait", "--timeout", "0.2"], { PAIRTTY_SESSION: "a" }).code).toBe(2);
});

test("clear empties only the calling agent's session", () => {
  show({ PAIRTTY_SESSION: "a" });
  show({ PAIRTTY_SESSION: "b" });
  expect(cli(["clear"], { PAIRTTY_SESSION: "a" }).out).toContain("cleared session a");
  expect(names()).toEqual(["b"]);
});

test("sessions list newest drawing first and skip sessions with no docs", () => {
  show({ PAIRTTY_SESSION: "old" });
  show({ PAIRTTY_SESSION: "new" });
  mkdirSync(join(home, "empty", "docs"), { recursive: true });
  expect(names()).toEqual(["new", "old"]);
  show({ PAIRTTY_SESSION: "old" });
  expect(names()).toEqual(["old", "new"]);
});

test("show tells the agent whether the open viewer is on its session, another one, or none", () => {
  const viewer = (pid: number, name: string) => writeFileSync(join(home, "viewer.json"), JSON.stringify({ pid, session: name }));
  expect(show({ PAIRTTY_SESSION: "a" }).out).toContain("no viewer is open");
  viewer(process.pid, "a");
  expect(show({ PAIRTTY_SESSION: "a" }).out).toContain("in the open viewer");
  expect(show({ PAIRTTY_SESSION: "b" }).out).toContain("the open viewer is on a");
  viewer(2 ** 22 + 1, "a");
  expect(show({ PAIRTTY_SESSION: "a" }).out).toContain("no viewer is open");
});

test("a session name that could escape ~/.pairtty is rejected or kept inside it", () => {
  for (const bad of ["..", "."]) expect(cli(["show", "--session", bad, "-"], {}, SRC).code).not.toBe(0);
  show({ HERDR_PANE_ID: "../x" });
  expect(names()).toEqual([".._x"]);
});
