import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "../src/cli.command.ts");
const SOURCE = `root = Text("hi")`;

type Reply = { id: number; result: { content: { text: string }[]; isError?: boolean; tools: ToolEntry[] } };
type ToolEntry = { name: string; description: string; inputSchema: { properties: Record<string, unknown>; additionalProperties?: boolean } };

const procs: Bun.Subprocess[] = [];
afterEach(() => {
  for (const p of procs.splice(0)) p.kill();
});

class Server {
  readonly home = mkdtempSync(join(tmpdir(), "pairtty-mcp-args-"));
  private readonly replies: Reply[] = [];
  private readonly proc: Bun.Subprocess<"pipe", "pipe", "pipe">;
  private nextId = 1;
  constructor() {
    const env: Record<string, string | undefined> = {
      ...process.env,
      PAIRTTY_HOME: this.home,
      PAIRTTY_SESSION: "s",
      PAIRTTY_CONFIG: join(this.home, "config.toml"),
      PAIRTTY_PRUNE: "0",
    };
    // A pinned test still runs the call, and render_ui must not open a pane in the multiplexer the test runs inside.
    for (const k of Object.keys(env)) if (/^(TMUX|HERDR|ZELLIJ|WEZTERM|KITTY)/.test(k)) delete env[k];
    this.proc = Bun.spawn(["bun", CLI, "mcp"], { env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    procs.push(this.proc);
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
  private async request(method: string, params: object, ms = 3_000) {
    const id = this.nextId++;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    this.proc.stdin.flush();
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(10)) {
      const r = this.replies.find((m) => m.id === id);
      if (r) return r.result;
    }
    throw new Error(`no reply to ${method} within ${ms} ms`);
  }
  async tool(name: string, args: object) {
    const r = await this.request("tools/call", { name, arguments: args });
    return { isError: r.isError === true, text: r.content[0]!.text };
  }
  tools = async () => (await this.request("tools/list", {})).tools;
  docs() {
    const dir = join(this.home, "s", "docs");
    return existsSync(dir) ? readdirSync(dir) : [];
  }
}

test.failing("render_ui with an argument it does not declare is an error that names it and lists the arguments, and draws nothing", async () => {
  const s = new Server();
  const r = await s.tool("render_ui", { source: SOURCE, id: "x" });
  expect(r.isError).toBe(true);
  expect(r.text).toContain("render_ui has no argument `id`");
  for (const name of ["source", "title", "base_dir", "replace"]) expect(r.text).toContain(`  ${name} (string`);
  expect(s.docs()).toEqual([]);
});

test.failing("a misnamed argument close to a declared one gets a did-you-mean", async () => {
  const s = new Server();
  const waited = await s.tool("await_feedback", { timeout: 5 });
  expect(waited.isError).toBe(true);
  expect(waited.text).toContain("await_feedback has no argument `timeout` (did you mean timeout_s?)");
  const drawn = await s.tool("render_ui", { source: SOURCE, baseDir: "/tmp" });
  expect(drawn.text).toContain("render_ui has no argument `baseDir` (did you mean base_dir?)");
});

test.failing("a declared argument of the wrong type is an error instead of a silent default", async () => {
  const s = new Server();
  const drawn = await s.tool("render_ui", { source: SOURCE, title: 5 });
  expect(drawn.isError).toBe(true);
  expect(drawn.text).toContain("render_ui argument `title` must be a string, not a number");
  expect(s.docs()).toEqual([]);
  const waited = await s.tool("await_feedback", { timeout_s: "5" });
  expect(waited.isError).toBe(true);
  expect(waited.text).toContain("await_feedback argument `timeout_s` must be a number, not a string");
});

test.failing("a tool without arguments rejects one, and does not run", async () => {
  const s = new Server();
  await s.tool("render_ui", { source: SOURCE });
  const r = await s.tool("clear_ui", { all: true });
  expect(r.isError).toBe(true);
  expect(r.text).toContain("clear_ui has no argument `all`");
  expect(r.text).toContain("clear_ui takes no arguments");
  expect(s.docs()).toHaveLength(1);
});

test.failing("a missing required argument is an error that lists the arguments", async () => {
  const r = await new Server().tool("render_ui", { title: "t" });
  expect(r.isError).toBe(true);
  expect(r.text).toContain("render_ui needs the argument `source`");
  expect(r.text).toContain("  source (string, required)");
});

test.failing("every tool's schema forbids undeclared arguments, and its description names each declared one", async () => {
  const tools = await new Server().tools();
  expect(tools.map((t) => t.name).sort()).toEqual(["await_feedback", "clear_ui", "get_ui_guide", "render_ui"]);
  for (const t of tools) {
    expect(t.inputSchema.additionalProperties).toBe(false);
    for (const name of Object.keys(t.inputSchema.properties)) expect(t.description).toContain(`\`${name}\``);
  }
});
