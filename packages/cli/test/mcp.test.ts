import { beforeEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appendFeedback } from "@pairtty/store/feedback/feedback.repository";
import { listDocs, loadDoc } from "@pairtty/store/doc/doc.repository";
import { session } from "@pairtty/store/session/session.repository";
import type { DocId } from "@pairtty/store/doc/doc.model";
import { version } from "../package.json" with { type: "json" };
import { runMcp } from "../src/mcp.command.ts";
import { sandbox } from "./sandbox.ts";

const box = sandbox("mcp");
let dir = "";
beforeEach(() => {
  dir = box.reset();
});

type Reply = { jsonrpc: "2.0"; id: number | string | null; result?: Record<string, unknown>; error?: { code: number; message: string } };
type Text = { content: { type: "text"; text: string }[]; isError?: boolean };

class Client {
  readonly replies: Reply[] = [];
  readonly done: Promise<void>;
  private chunks: (Uint8Array | null)[] = [];
  private wake: (() => void) | null = null;
  constructor() {
    this.done = runMcp(session("s"), this.input(), (line) => {
      this.replies.push(JSON.parse(line));
      return true;
    });
  }
  private async *input() {
    for (;;) {
      while (!this.chunks.length) await new Promise<void>((r) => (this.wake = r));
      const c = this.chunks.shift()!;
      if (c === null) return;
      yield c;
    }
  }
  raw(text: string | null) {
    this.chunks.push(text === null ? null : new TextEncoder().encode(text));
    this.wake?.();
  }
  send(...msgs: object[]) {
    this.raw(msgs.map((m) => JSON.stringify(m) + "\n").join(""));
  }
  async reply(id: number | string | null, ms = 5000) {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(5)) {
      const r = this.replies.find((m) => m.id === id);
      if (r) return r;
    }
    throw new Error(`no reply to ${id} within ${ms} ms`);
  }
  async call(id: number, method: string, params?: object) {
    this.send({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
    return this.reply(id);
  }
  async tool(id: number, name: string, args?: object) {
    return (await this.call(id, "tools/call", { name, arguments: args })).result as Text;
  }
  async close() {
    this.raw(null);
    await this.done;
  }
}

const writeConfig = (toml: string) => writeFileSync(process.env.PAIRTTY_CONFIG!, toml);

test("initialize names the server, echoes the client's protocol, and says pairtty never opens a pane by default", async () => {
  const c = new Client();
  const init = await c.call(1, "initialize", { protocolVersion: "2024-11-05" });
  expect(init.result).toMatchObject({ protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "pairtty", version } });
  expect(init.result!.instructions).toContain("Never claim a pane or window was opened");
  expect((await c.call(2, "initialize")).result!.protocolVersion).toBe("2025-06-18");
  expect((await c.call(3, "ping")).result).toEqual({});
  await c.close();
});

test("with a viewer launch configured, the instructions say a pane may open and render_ui tells when", async () => {
  writeConfig(`[viewer]\nopen = "pane"\n`);
  const c = new Client();
  const { instructions } = (await c.call(1, "initialize")).result as { instructions: string };
  expect(instructions).toContain("pairtty opens one in a new pane of your terminal multiplexer");
  expect(instructions).toContain("Say a pane was opened only when render_ui reports that pairtty opened one.");
  writeConfig(`[viewer]\nopen = "nope"\n`);
  expect(((await c.call(2, "initialize")).result as { instructions: string }).instructions).toContain("pairtty never opens one");
  await c.close();
});

test("tools/list offers the four tools, each with an input schema", async () => {
  const c = new Client();
  const { tools } = (await c.call(1, "tools/list")).result as { tools: { name: string; description: string; inputSchema: { type: string } }[] };
  expect(tools.map((t) => t.name)).toEqual(["render_ui", "get_ui_guide", "await_feedback", "clear_ui"]);
  for (const t of tools) expect([typeof t.description, t.inputSchema.type]).toEqual(["string", "object"]);
  await c.close();
});

test("render_ui stores the doc with its title and base dir, and returns its id and statement ids", async () => {
  const c = new Client();
  const r = await c.tool(1, "render_ui", { source: 'root = Stack([a])\na = Text("hi")', title: "Plan", base_dir: dir });
  const [id] = listDocs(session("s"));
  expect(r.isError).toBeUndefined();
  expect(r.content[0]!.text).toStartWith(`Rendered doc ${id}. No viewer is running`);
  expect(r.content[0]!.text).toEndWith("\nStatement ids: root, a");
  expect(loadDoc(session("s"), id!)).toMatchObject({ title: "Plan", baseDir: dir });
  const cwd = await c.tool(2, "render_ui", { source: 'root = Text("x")' });
  expect(cwd.isError).toBeUndefined();
  expect(loadDoc(session("s"), listDocs(session("s")).at(-1)!)?.baseDir).toBe(process.cwd());
  await c.close();
});

test("render_ui with replace redraws that doc in place", async () => {
  const c = new Client();
  await c.tool(1, "render_ui", { source: 'root = Text("v1")' });
  const [id] = listDocs(session("s"));
  const r = await c.tool(2, "render_ui", { source: 'root = Text("v2")', replace: id });
  expect(r.content[0]!.text).toStartWith(`Replaced doc ${id}. `);
  expect(listDocs(session("s"))).toEqual([id!]);
  expect(loadDoc(session("s"), id!)?.source).toContain("v2");
  await c.close();
});

test("render_ui reports warnings after the statement ids, each with its line", async () => {
  const c = new Client();
  const r = await c.tool(1, "render_ui", { source: 'root = Text("x")\nstray = Text("y")' });
  expect(r.content[0]!.text).toEndWith("Statement ids: root\nWarnings:\nline 2: `stray` is defined but not reachable from root");
  await c.close();
});

test.each([
  ["no source", {}, "render_ui needs the argument `source`."],
  ["a non-string replace", { source: 'root = Text("x")', replace: 3 }, "render_ui argument `replace` must be a string, not a number."],
  ["a replace of a doc this session never drew", { source: 'root = Text("x")', replace: "20260101-000000-abcd" }, "Cannot replace: "],
  ["a program with errors", { source: "root = Nope()" }, "pairtty rejected the program. Fix these statements and call render_ui again:\nline 1: "],
])("render_ui refuses %s and stores nothing", async (_name, args, message) => {
  const c = new Client();
  const r = await c.tool(1, "render_ui", args);
  expect(r.isError).toBe(true);
  expect(r.content[0]!.text).toContain(message);
  expect(listDocs(session("s"))).toEqual([]);
  await c.close();
});

test("get_ui_guide returns the guide, and a broken config file comes back as an error the user must fix", async () => {
  const c = new Client();
  const guide = await c.tool(1, "get_ui_guide");
  expect(guide.isError).toBeUndefined();
  expect(guide.content[0]!.text).toContain("root = ");
  writeConfig(`[viewer]\ntheme = "solarized"\n`);
  for (const r of [await c.tool(2, "get_ui_guide"), await c.tool(3, "render_ui", { source: 'root = Text("x")' })]) {
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toStartWith(`pairtty's config file has errors, which the user needs to fix:\n${process.env.PAIRTTY_CONFIG}: viewer.theme: `);
  }
  await c.close();
});

test("await_feedback returns pending feedback as JSON lines, or says none came within the timeout", async () => {
  const ch = session("s");
  mkdirSync(ch.dir, { recursive: true });
  appendFeedback(ch, { docId: "d1" as DocId, kind: "ask", text: "why?", at: "2026-11-28T00:00:00Z" });
  const c = new Client();
  const got = await c.tool(1, "await_feedback", { timeout_s: 1 });
  expect(got.content[0]!.text.split("\n").map((l) => JSON.parse(l).text)).toEqual(["why?"]);
  expect((await c.tool(2, "await_feedback", { timeout_s: 0 })).content[0]!.text).toBe("No feedback within 0s.");
  await c.close();
});

test("a cancelled await_feedback gets no reply, and one still waiting when the client closes says it stopped", async () => {
  const c = new Client();
  c.send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "await_feedback", arguments: { timeout_s: 30 } } });
  c.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } });
  await c.call(2, "ping");
  c.send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "await_feedback" } });
  await c.call(4, "ping");
  await c.close();
  expect(((await c.reply(3)).result as Text).content[0]!.text).toBe("Stopped waiting: the request was cancelled or the client closed its input.");
  expect(c.replies.some((r) => r.id === 1)).toBe(false);
});

test("clear_ui removes the session's docs", async () => {
  const c = new Client();
  await c.tool(1, "render_ui", { source: 'root = Text("x")' });
  expect((await c.tool(2, "clear_ui")).content[0]!.text).toBe("Cleared session s.");
  expect(listDocs(session("s"))).toEqual([]);
  await c.close();
});

test("protocol errors carry JSON-RPC codes, and notifications get no reply", async () => {
  const c = new Client();
  c.raw("{not json\n");
  expect((await c.reply(null)).error).toEqual({ code: -32700, message: "parse error" });
  c.replies.length = 0;
  c.send({ jsonrpc: "2.0", id: 9 });
  expect((await c.reply(null)).error).toEqual({ code: -32600, message: "invalid request" });
  expect((await c.call(1, "tools/call", { name: "draw" })).error).toEqual({ code: -32602, message: "unknown tool draw" });
  expect((await c.call(2, "tools/call", { name: "toString" })).error).toEqual({ code: -32602, message: "unknown tool toString" });
  expect((await c.call(3, "resources/list")).error).toEqual({ code: -32601, message: "method not found: resources/list" });
  c.send({ jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: null, method: "ping" }, { jsonrpc: "2.0", method: "bogus" });
  await c.call(4, "ping");
  expect(c.replies.map((r) => r.id)).toEqual([null, 1, 2, 3, 4]);
  await c.close();
});

test("a request split across reads, and blank lines between requests, are read whole", async () => {
  const c = new Client();
  const ping = JSON.stringify({ jsonrpc: "2.0", id: "a", method: "ping" });
  c.raw(ping.slice(0, 10));
  c.raw(`${ping.slice(10)}\n\n   \n`);
  expect((await c.reply("a")).result).toEqual({});
  await c.close();
});

test("an older binary than the plugin puts the update notice before render_ui and guide text, after errors, and not on other tools", async () => {
  const plugin = join(dir, "plugin");
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  writeFileSync(join(plugin, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "pairtty", version: "99.0.0" }));
  process.env.PAIRTTY_PLUGIN_ROOT = plugin;
  const c = new Client();
  const notice = `The pairtty binary (${version}) is older than the pairtty plugin (99.0.0).`;
  expect((await c.tool(1, "render_ui", { source: 'root = Text("x")' })).content[0]!.text).toStartWith(`${notice}`);
  expect((await c.tool(2, "get_ui_guide")).content[0]!.text).toStartWith(`${notice}`);
  const failed = (await c.tool(3, "render_ui", {})).content[0]!.text;
  expect(failed).toStartWith("render_ui needs the argument `source`.\n");
  expect(failed).toContain(notice);
  expect((await c.tool(4, "clear_ui")).content[0]!.text).toBe("Cleared session s.");
  await c.close();
});
