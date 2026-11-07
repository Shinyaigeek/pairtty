import { afterEach, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PAIRTTY, ROOT, useSandbox, type Env, type Sandbox } from "../src/harness.ts";

const box = useSandbox();
const LEFTOVER_WAITER_POLLS_MS = 400;

const GOOD = `root = Stack([a, pick])\na = Text("hi")\npick = Choice("ok?", ["y", "n"])`;
const item = (text: string) => ({ docId: "d1", kind: "ask", text, at: "2026-11-04T11:29:16.216Z" });

const docs = (t: Sandbox, session = "agent-a") => {
  const dir = join(t.home, session, "docs");
  return existsSync(dir) ? readdirSync(dir) : [];
};

const wires: Wire[] = [];
afterEach(() => {
  for (const w of wires.splice(0)) w.proc.kill();
});

class Wire {
  readonly replies: any[] = [];
  readonly proc: Bun.Subprocess<"pipe", "pipe", "pipe">;
  constructor(t: Sandbox, env: Env = {}) {
    this.proc = Bun.spawn([...PAIRTTY, "mcp"], { env: { ...t.env, ...env }, cwd: ROOT, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    wires.push(this);
    void this.pump();
  }
  private async pump() {
    let buf = "";
    const decoder = new TextDecoder();
    for await (const chunk of this.proc.stdout) {
      buf += decoder.decode(chunk, { stream: true });
      for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
        this.replies.push(JSON.parse(buf.slice(0, nl)));
        buf = buf.slice(nl + 1);
      }
    }
  }
  send(line: string | object) {
    this.proc.stdin.write((typeof line === "string" ? line : JSON.stringify(line)) + "\n");
    this.proc.stdin.flush();
  }
  async reply(id: number | string, ms = 5000) {
    const end = Date.now() + ms;
    for (;;) {
      const r = this.replies.find((m) => m.id === id);
      if (r) return r;
      if (Date.now() > end) throw new Error(`no reply to ${id} within ${ms} ms; got ${JSON.stringify(this.replies)}`);
      await Bun.sleep(10);
    }
  }
  closeStdin() {
    this.proc.stdin.end();
  }
  exited = (ms: number) => Promise.race([this.proc.exited, Bun.sleep(ms).then(() => "running" as const)]);
}

const ping = (id: number | string) => ({ jsonrpc: "2.0", id, method: "ping" });
const call = (id: number, name: string, args: object = {}) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

test("initialize names the server, and tools/list offers the four tools", async () => {
  const m = box.current.mcp();
  const init = await m.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } });
  expect(init.result.serverInfo.name).toBe("pairtty");
  m.raw(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
  const list = await m.request("tools/list");
  expect(list.result.tools.map((t: any) => t.name).sort()).toEqual(["await_feedback", "clear_ui", "get_ui_guide", "render_ui"]);
});

test("an unknown method gets a method-not-found error", async () => {
  const r = await box.current.mcp().request("nope");
  expect(r.error.code).toBe(-32601);
});

test("an unknown tool gets an invalid-params error naming it", async () => {
  const m = box.current.mcp();
  const r = await m.request("tools/call", { name: "draw_a_pony", arguments: {} });
  expect(r.error.code).toBe(-32602);
  expect(r.error.message).toContain("draw_a_pony");
  expect(r.result).toBeUndefined();
  expect((await m.request("ping")).result).toEqual({});
});

test("render_ui returns errors as `line N: message`, as an error, and stores nothing", async () => {
  const t = box.current;
  const r = await t.mcp().tool("render_ui", { source: `root = Stack([a])\na = Txet("hi")` });
  expect(r.isError).toBe(true);
  expect(r.text).toContain("line 2: unknown component `Txet` (did you mean Text?)");
  expect(t.sessions()).toEqual([]);
});

test("render_ui puts each error on its own statement's line", async () => {
  const t = box.current;
  const source = `title = "t"\nroot = Stack([a, b])\na = Txet("hi")\nb = Steps([["Build", "later"]])`;
  const first = await t.mcp().tool("render_ui", { source });
  expect(first.isError).toBe(true);
  expect(first.text).toContain("line 3: unknown component `Txet`");
  const r = await t.mcp().tool("render_ui", { source: source.replace("Txet", "Text") });
  expect(r.isError).toBe(true);
  expect(r.text).toContain("line 4: Steps argument `steps[0][1]`");
  expect(t.sessions()).toEqual([]);
});

test("render_ui without a source is an error", async () => {
  const r = await box.current.mcp().tool("render_ui", {});
  expect(r.isError).toBe(true);
});

test("render_ui stores the doc, says no viewer is running, and returns the statement ids", async () => {
  const t = box.current;
  const r = await t.mcp().tool("render_ui", { source: GOOD });
  expect(r.isError).toBe(false);
  expect(r.text).toMatch(/Rendered doc .*No viewer is running/s);
  expect(r.text).toContain("Statement ids: root, a, pick");
  const [file] = docs(t);
  expect(r.text).toContain(file!.replace(/\.json$/, ""));
  expect(docs(t)).toHaveLength(1);
});

test("render_ui's title reaches the viewer header", async () => {
  const t = box.current;
  await t.mcp().tool("render_ui", { source: GOOD, title: "Named by the tool" });
  await t.viewer().until("Named by the tool");
});

test("render_ui resolves a relative Image against base_dir", async () => {
  const t = box.current;
  const dir = join(t.home, "assets-here");
  mkdirSync(dir);
  copyFileSync(join(ROOT, "examples/assets/pairtty.png"), join(dir, "pic.png"));
  const m = t.mcp();
  const source = `root = Image("pic.png")`;
  expect((await m.tool("render_ui", { source })).text).toContain("line 1: Image");
  expect((await m.tool("render_ui", { source, base_dir: dir })).isError).toBe(false);
});

test("get_ui_guide returns exactly what `pairtty guide` prints", async () => {
  const t = box.current;
  const r = await t.mcp().tool("get_ui_guide");
  expect(r.isError).toBe(false);
  expect(r.text).toContain("Flow(edges, nodes?, direction?, title?)");
  expect(r.text).toBe(t.cli(["guide"]).out);
});

test("clear_ui empties the session's docs and pending feedback, and no other session's", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: GOOD });
  t.appendFeedback("agent-a", item("mine"));
  t.show({ source: GOOD }, { session: "agent-b" });
  t.appendFeedback("agent-b", item("theirs"));

  const r = await m.tool("clear_ui");
  expect(r.text).toContain("Cleared");

  expect(docs(t)).toEqual([]);
  expect(t.feedback()).toEqual([]);
  expect(t.sessions()).toEqual(["agent-b"]);
  expect(t.feedback("agent-b")).toEqual([item("theirs")]);
  expect((await m.tool("render_ui", { source: GOOD })).isError).toBe(false);
  expect(docs(t)).toHaveLength(1);
});

test("await_feedback blocks until feedback lands and returns docId + statementId", async () => {
  const t = box.current;
  const m = t.mcp();
  const answer = { docId: "d1", statementId: "pick", kind: "choice", value: ["y"], at: "now" };
  setTimeout(() => t.appendFeedback("agent-a", answer), 300);
  const started = Date.now();
  const r = await m.tool("await_feedback", { timeout_s: 5 });
  expect(Date.now() - started).toBeGreaterThan(250);
  expect(JSON.parse(r.text)).toEqual(answer);
});

test("await_feedback times out without an error, and an item arriving later is still delivered", async () => {
  const t = box.current;
  const m = t.mcp();
  const started = Date.now();
  const r = await m.tool("await_feedback", { timeout_s: 0.3 });
  expect(Date.now() - started).toBeGreaterThanOrEqual(300);
  expect(r.isError).toBe(false);
  expect(r.text).toContain("No feedback");
  t.appendFeedback("agent-a", item("late"));
  expect(JSON.parse((await m.tool("await_feedback", { timeout_s: 5 })).text)).toEqual(item("late"));
});

test("await_feedback returns several pending items as JSON lines", async () => {
  const t = box.current;
  t.appendFeedback("agent-a", item("one"));
  t.appendFeedback("agent-a", item("two"));
  const r = await t.mcp().tool("await_feedback", { timeout_s: 5 });
  expect(r.text.split("\n").map((l) => JSON.parse(l))).toEqual([item("one"), item("two")]);
});

test("a blocked await_feedback does not hold up other requests", async () => {
  const t = box.current;
  const m = t.mcp();
  let settled = false;
  const blocked = m.tool("await_feedback", { timeout_s: 20 }).finally(() => (settled = true));
  expect((await m.tool("render_ui", { source: GOOD })).isError).toBe(false);
  expect((await m.request("ping")).result).toEqual({});
  expect(settled).toBe(false);
  t.appendFeedback("agent-a", item("done"));
  expect(JSON.parse((await blocked).text)).toEqual(item("done"));
});

test("each item is delivered once between await_feedback and `pairtty feedback`", async () => {
  const t = box.current;
  const m = t.mcp();
  t.appendFeedback("agent-a", item("first"));
  expect(JSON.parse((await m.tool("await_feedback", { timeout_s: 5 })).text)).toEqual(item("first"));
  expect(t.feedback()).toEqual([]);

  t.appendFeedback("agent-a", item("second"));
  expect(t.feedback()).toEqual([item("second")]);
  expect((await m.tool("await_feedback", { timeout_s: 0.2 })).text).toContain("No feedback");
});

test("a malformed JSON line does not kill the server", async () => {
  const w = new Wire(box.current);
  w.send("this is { not json");
  w.send("{\"jsonrpc\":\"2.0\",\"id\":");
  w.send(ping(7));
  expect((await w.reply(7)).result).toEqual({});
});

test("valid JSON that is not a request does not kill the server", async () => {
  const w = new Wire(box.current);
  for (const line of ["42", '"text"', "[]", "{}", "true"]) w.send(line);
  w.send(ping(7));
  expect((await w.reply(7)).result).toEqual({});
});

test("a JSON null line does not stop the server answering", async () => {
  const w = new Wire(box.current);
  w.send("null");
  w.send(ping(7));
  expect((await w.reply(7)).result).toEqual({});
});

test("a JSON null line leaves no stack trace and no failing exit code", async () => {
  const w = new Wire(box.current);
  w.send("null");
  w.send(ping(7));
  await w.reply(7);
  w.closeStdin();
  const code = await w.exited(5000);
  expect(await new Response(w.proc.stderr).text()).not.toMatch(/^\s+at .*:\d+:\d+\)?$/m);
  expect(code).toBe(0);
});

test("notifications get no reply", async () => {
  const w = new Wire(box.current);
  w.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  w.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 99 } });
  w.send({ jsonrpc: "2.0", method: "notifications/never-heard-of-it" });
  w.send({ jsonrpc: "2.0", method: "nope" });
  w.send(ping(7));
  await w.reply(7);
  expect(w.replies.map((r) => r.id)).toEqual([7]);
});

test("a reply echoes the request's id, string or number", async () => {
  const w = new Wire(box.current);
  w.send(ping("abc"));
  w.send(ping(0));
  expect((await w.reply("abc")).result).toEqual({});
  expect((await w.reply(0)).result).toEqual({});
});

test("stdin closing ends the server with exit 0", async () => {
  const w = new Wire(box.current);
  w.send(ping(1));
  await w.reply(1);
  w.closeStdin();
  expect(await w.exited(5000)).toBe(0);
});

test("a tool call in flight when stdin closes still gets its reply", async () => {
  const w = new Wire(box.current);
  w.send(call(1, "render_ui", { source: GOOD }));
  w.closeStdin();
  expect((await w.reply(1)).result.content[0].text).toContain("Rendered doc");
});

test("stdin closing ends a server blocked in await_feedback", async () => {
  const w = new Wire(box.current);
  w.send(call(1, "await_feedback", { timeout_s: 30 }));
  w.send(ping(2));
  await w.reply(2);
  w.closeStdin();
  expect(await w.exited(3000)).toBe(0);
});

test("a server whose client is gone does not swallow the next answer", async () => {
  const t = box.current;
  const w = new Wire(t);
  w.send(call(1, "await_feedback", { timeout_s: 30 }));
  w.send(ping(2));
  await w.reply(2);
  w.closeStdin();
  await w.exited(500);
  t.appendFeedback("agent-a", item("for the next agent"));
  await Bun.sleep(LEFTOVER_WAITER_POLLS_MS);
  expect(t.feedback()).toEqual([item("for the next agent")]);
});

test("a cancelled await_feedback gets no reply and leaves the answer for the next call", async () => {
  const t = box.current;
  const w = new Wire(t);
  w.send(call(1, "await_feedback", { timeout_s: 30 }));
  w.send(ping(2));
  await w.reply(2);
  w.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } });
  w.send(ping(3));
  await w.reply(3);
  await Bun.sleep(LEFTOVER_WAITER_POLLS_MS);
  t.appendFeedback("agent-a", item("for the next call"));
  await Bun.sleep(LEFTOVER_WAITER_POLLS_MS);
  expect(w.replies.some((r: any) => r.id === 1)).toBe(false);
  expect(t.feedback()).toEqual([item("for the next call")]);
});

test("a wait ended by stdin closing does not claim the timeout passed", async () => {
  const w = new Wire(box.current);
  w.send(call(1, "await_feedback", { timeout_s: 30 }));
  w.closeStdin();
  const reply = await w.reply(1);
  expect(reply.result.content[0].text).not.toContain("No feedback within");
});

test("a tool name that is an inherited object property is an unknown tool", async () => {
  const w = new Wire(box.current);
  w.send(call(1, "constructor"));
  expect((await w.reply(1)).error.code).toBe(-32602);
});

test("an answer already queued survives a call cancelled in the same read", async () => {
  const t = box.current;
  t.appendFeedback("agent-a", item("queued"));
  const w = new Wire(t);
  const cancel = { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } };
  w.send([call(1, "await_feedback", { timeout_s: 5 }), cancel, ping(2)].map((m) => JSON.stringify(m)).join("\n"));
  await w.reply(2);
  await Bun.sleep(LEFTOVER_WAITER_POLLS_MS);
  expect(w.replies.some((r: any) => r.id === 1)).toBe(false);
  expect(t.feedback()).toEqual([item("queued")]);
});

test("a cancelled call that fails sends no error reply", async () => {
  const w = new Wire(box.current);
  const cancel = { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } };
  w.send([call(1, "no_such_tool"), cancel, ping(2)].map((m) => JSON.stringify(m)).join("\n"));
  await w.reply(2);
  await Bun.sleep(LEFTOVER_WAITER_POLLS_MS);
  expect(w.replies.some((r: any) => r.id === 1)).toBe(false);
});

test("a second call that reuses a finished id can still be cancelled", async () => {
  const t = box.current;
  const w = new Wire(t);
  const cancel = { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } };
  w.send(call(1, "await_feedback", { timeout_s: 30 }));
  w.send(cancel);
  w.send(call(1, "await_feedback", { timeout_s: 30 }));
  await Bun.sleep(LEFTOVER_WAITER_POLLS_MS);
  w.send(cancel);
  w.send(ping(2));
  await w.reply(2);
  await Bun.sleep(LEFTOVER_WAITER_POLLS_MS);
  t.appendFeedback("agent-a", item("for the next call"));
  await Bun.sleep(LEFTOVER_WAITER_POLLS_MS);
  expect(t.feedback()).toEqual([item("for the next call")]);
});
