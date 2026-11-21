import { afterEach, beforeEach, expect, setDefaultTimeout } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const ROOT = join(import.meta.dir, "../../..");
export const example = (name: string) => join(ROOT, "examples", `${name}.oui`);

export const PAIRTTY = process.env.PAIRTTY_BIN ? [process.env.PAIRTTY_BIN] : ["bun", join(ROOT, "packages/cli/src/cli.ts")];

setDefaultTimeout(30_000);
// Waiting long costs only a failing test, and a shared 2-core CI runner can take seconds to paint.
const WAIT_MS = 15_000;
// A command that hangs must fail its test, not block the whole run inside spawnSync.
const SYNC_LIMIT_MS = 20_000;

export type Result = { code: number; out: string; err: string };
export type Env = Record<string, string | undefined>;
type Matcher = string | RegExp | ((screen: string) => boolean);
export type Cell = { x: number; y: number };

const matches = (screen: string, m: Matcher) => (typeof m === "string" ? screen.includes(m) : m instanceof RegExp ? m.test(screen) : m(screen));

function cleanEnv(home: string): Env {
  // The user's own config must not reach a test; a test writes `config.toml` into the sandbox to use one.
  const env: Env = {
    ...process.env,
    PAIRTTY_HOME: home,
    PAIRTTY_IMAGES: "0",
    PAIRTTY_CLIPBOARD: "0",
    // Otherwise each test's first show starts a prune in the background; test/prune.test.ts turns it back on.
    PAIRTTY_PRUNE: "0",
    PAIRTTY_SESSION: "agent-a",
    PAIRTTY_CONFIG: join(home, "config.toml"),
    CLAUDE_CODE_PLUGIN_CACHE_DIR: join(home, "claude-plugins"),
  };
  delete env.PAIRTTY_PLUGIN_ROOT;
  delete env.PAIRTTY_RELEASE_URL;
  for (const k of Object.keys(env)) if (/^(TMUX|HERDR|ZELLIJ|WEZTERM|KITTY)/.test(k)) delete env[k];
  delete env.PAIRTTY_MOUSE;
  return env;
}

export class Pane {
  constructor(
    protected readonly box: Sandbox,
    readonly name: string,
  ) {}

  screen = () => this.box.tmux("capture-pane", "-p", "-t", this.name).out;
  styled = () => this.box.tmux("capture-pane", "-p", "-e", "-t", this.name).out;
  keys = (...k: string[]) => void this.box.tmux("send-keys", "-t", this.name, ...k);
  type = (t: string) => void this.box.tmux("send-keys", "-t", this.name, "-l", t);
  bytes = (...hex: string[]) => void this.box.tmux("send-keys", "-t", this.name, "-H", ...hex);
  paste(t: string) {
    this.box.tmux("set-buffer", t);
    this.box.tmux("paste-buffer", "-p", "-t", this.name);
  }
  resize = (cols: number, rows: number) => void this.box.tmux("resize-window", "-t", this.name, "-x", String(cols), "-y", String(rows));
  query = (fmt: string) => this.box.tmux("display", "-p", "-t", this.name, fmt).out.trim();
  modes() {
    const [mouseAny, mouseSgr, alternate, cursor] = this.query("#{mouse_any_flag} #{mouse_sgr_flag} #{alternate_on} #{cursor_flag}").split(" ");
    return { mouse: mouseAny === "1" && mouseSgr === "1", alternate: alternate === "1", cursor: cursor === "1" };
  }
  caret() {
    const [x, y] = this.query("#{cursor_x} #{cursor_y}").split(" ").map(Number);
    return { x: x!, y: y! };
  }

  async until(m: Matcher, ms = WAIT_MS, read: () => string = this.screen): Promise<string> {
    const end = Date.now() + ms;
    let s = read();
    while (!matches(s, m)) {
      if (Date.now() > end) throw new Error(`timed out after ${ms} ms waiting for ${m}\n--- screen of ${this.name} ---\n${s}`);
      await Bun.sleep(25);
      s = read();
    }
    return s;
  }

  locate(text: string, opts: { below?: string; nth?: number } = {}): Cell {
    const s = this.screen();
    const lines = s.split("\n");
    const from = opts.below ? lines.findIndex((l) => l.includes(opts.below!)) : 0;
    let nth = opts.nth ?? 0;
    for (let y = Math.max(from, 0); from >= 0 && y < lines.length; y++) {
      const i = lines[y]!.indexOf(text);
      if (i >= 0 && nth-- === 0) return { x: Bun.stringWidth(lines[y]!.slice(0, i)) + 1, y: y + 1 };
    }
    throw new Error(`"${text}" is not on screen${opts.below ? ` below "${opts.below}"` : ""}\n--- screen of ${this.name} ---\n${s}`);
  }

  private report = (b: number, p: Cell, up = false) => this.type(`\x1b[<${b};${p.x};${p.y}${up ? "m" : "M"}`);
  hover = (p: Cell) => this.report(35, p);
  wheel = (dir: "up" | "down", p: Cell = { x: 5, y: 5 }) => this.report(dir === "down" ? 65 : 64, p);
  press(p: Cell) {
    this.report(0, p);
    this.report(0, p, true);
  }
  click(text: string, opts: { below?: string; nth?: number } = {}) {
    const p = this.locate(text, opts);
    this.hover(p);
    this.press(p);
  }
}

export class Viewer extends Pane {
  async exit(ms = WAIT_MS): Promise<number> {
    const s = await this.until(/VIEWER-EXITED \d+/, ms);
    return Number(/VIEWER-EXITED (\d+)/.exec(s)![1]);
  }
  /** Signal the sandbox's one running viewer. */
  signal(name: "SIGTERM" | "SIGHUP" | "SIGINT") {
    const all = this.box.viewers();
    if (all.length !== 1) throw new Error(`expected one viewer, found ${all.length}`);
    process.kill(all[0]!.pid, name);
  }
}

export class McpClient {
  private buf = "";
  private nextId = 1;
  private readonly pending = new Map<number, (m: any) => void>();
  readonly closed: Promise<void>;
  constructor(private readonly proc: Bun.Subprocess<"pipe", "pipe", "pipe">) {
    this.closed = this.pump();
  }
  private async pump() {
    const reader = this.proc.stdout.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      this.buf += new TextDecoder().decode(value);
      for (let nl = this.buf.indexOf("\n"); nl >= 0; nl = this.buf.indexOf("\n")) {
        const line = this.buf.slice(0, nl);
        this.buf = this.buf.slice(nl + 1);
        const msg = JSON.parse(line);
        this.pending.get(msg.id)?.(msg);
        this.pending.delete(msg.id);
      }
    }
  }
  raw(line: string) {
    this.proc.stdin.write(line + "\n");
    this.proc.stdin.flush();
  }
  request(method: string, params?: object): Promise<any> {
    const id = this.nextId++;
    const reply = new Promise((resolve) => this.pending.set(id, resolve));
    this.raw(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }));
    return reply;
  }
  async tool(name: string, args: object = {}): Promise<{ isError: boolean; text: string }> {
    const r = await this.request("tools/call", { name, arguments: args });
    return { isError: !!r.result.isError, text: r.result.content[0].text };
  }
  kill = () => this.proc.kill();
  get pid() {
    return this.proc.pid;
  }
}

let sandboxes = 0;

const FAKE_HERDR = `#!/usr/bin/env bun
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
const log = process.env.FAKE_HERDR_LOG;
const calls = (() => { try { return readFileSync(log, "utf8").split("\\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } })();
appendFileSync(log, JSON.stringify(args) + "\\n");
if (args[0] === "pane" && args[1] === "split") {
  if (process.env.FAKE_HERDR_FAIL) {
    console.log(JSON.stringify({ error: { code: "pane_not_found", message: "pane not found" }, id: "cli:pane:split" }));
    process.exit(1);
  }
  const n = calls.filter((c) => c[1] === "split").length + 2;
  console.log(JSON.stringify({ id: "cli:pane:split", result: { pane: { agent_status: "unknown", cwd: "/", focused: false, pane_id: "w1:p" + n, tab_id: "w1:t1", workspace_id: "w1" }, type: "pane_info" } }));
} else if (args[0] === "pane" && args[1] === "run" && !process.env.FAKE_HERDR_STALL) {
  const split = calls.filter((c) => c[1] === "split").at(-1) ?? [];
  const env = split.filter((_, i) => split[i - 1] === "--env").map((kv) => "'" + kv.replaceAll("'", "'\\\\''") + "' ");
  const name = "herdr-" + args[2].replace(/\\W/g, "_");
  const cmd = (env.length ? "env " + env.join("") : "") + args.slice(3).join(" ");
  Bun.spawnSync(["tmux", "-L", process.env.FAKE_HERDR_TMUX, "-f", process.env.PAIRTTY_HOME + "/tmux.conf", "new-session", "-d", "-s", name, "-x", "100", "-y", "30", cmd]);
}
`;

const FAKE_MUX = `#!/usr/bin/env bun
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
const log = process.env.FAKE_MUX_LOG;
const opened = (() => { try { return readFileSync(log, "utf8").split("\\n").filter((l) => l.includes('"--"')).length; } catch { return 0; } })();
appendFileSync(log, JSON.stringify(args) + "\\n");
const dash = args.indexOf("--");
if (dash < 0) process.exit(0);
if (process.env.FAKE_MUX_FAIL) {
  console.error(process.env.FAKE_MUX_FAIL);
  process.exit(1);
}
const id = String(opened + 8);
const q = (s) => "'" + s.replaceAll("'", "'\\\\''") + "'";
Bun.spawnSync(["tmux", "-L", process.env.FAKE_MUX_TMUX, "-f", process.env.PAIRTTY_HOME + "/tmux.conf", "new-session", "-d", "-s", "mux-" + id, "-x", "100", "-y", "30", args.slice(dash + 1).map(q).join(" ")]);
if (process.env.FAKE_MUX_PRINTS_ID) console.log(id);
`;

const HOMES = join(tmpdir(), `pairtty-e2e-${process.getuid!()}`);
const LEFTOVER_MS = 10 * 60_000;
mkdirSync(HOMES, { recursive: true });
for (const name of readdirSync(HOMES)) {
  const dir = join(HOMES, name);
  try {
    if (Date.now() - statSync(dir).mtimeMs > LEFTOVER_MS) rmSync(dir, { recursive: true, force: true });
  } catch {}
}

export class Sandbox {
  readonly home = mkdtempSync(join(HOMES, "home-"));
  readonly env = cleanEnv(this.home);
  // Our own config keeps ~/.tmux.conf out, and set-clipboard on turns an app's OSC 52 into a paste buffer a test can read.
  private readonly conf = this.file("tmux.conf", "set -g set-clipboard on\n");
  private readonly sock = `pairtty-e2e-${process.pid}-${++sandboxes}`;
  private panes = 0;
  private readonly procs: { kill(): void }[] = [];

  private spawnSync(cmd: string[], env: Env, stdin?: string): Result {
    const r = Bun.spawnSync(cmd, { env, cwd: ROOT, timeout: SYNC_LIMIT_MS, stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin) });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  }
  tmux = (...args: string[]) => this.spawnSync(["tmux", "-L", this.sock, "-f", this.conf, ...args], this.env);

  cli(args: string[], opts: { stdin?: string; env?: Env } = {}): Result {
    return this.spawnSync([...PAIRTTY, ...args], { ...this.env, ...opts.env }, opts.stdin);
  }
  cliAsync(args: string[], opts: { env?: Env } = {}): Promise<Result> {
    const proc = Bun.spawn([...PAIRTTY, ...args], { env: { ...this.env, ...opts.env }, cwd: ROOT, stdout: "pipe", stderr: "pipe" });
    this.procs.push(proc);
    return (async () => {
      const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
      return { code: await proc.exited, out, err };
    })();
  }
  show(doc: { file: string } | { source: string }, opts: { session?: string; title?: string } = {}): Result {
    const flags = [...(opts.session ? ["--session", opts.session] : []), ...(opts.title ? ["--title", opts.title] : [])];
    const r = "file" in doc ? this.cli(["show", ...flags, doc.file]) : this.cli(["show", ...flags, "-"], { stdin: doc.source });
    if (r.code !== 0) throw new Error(`show failed (${r.code}): ${r.err}`);
    return r;
  }
  feedback(session?: string): any[] {
    const r = this.cli(["feedback", ...(session ? ["--session", session] : [])]);
    return r.out
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  }
  async nextFeedback(s = WAIT_MS / 1000, session?: string): Promise<any> {
    const r = await this.cliAsync(["feedback", "--wait", "--timeout", String(s), ...(session ? ["--session", session] : [])]);
    if (r.code !== 0) throw new Error(`no feedback within ${s}s (exit ${r.code})`);
    return JSON.parse(r.out.split("\n")[0]!);
  }

  async onlyFeedback(): Promise<any> {
    const r = await this.cliAsync(["feedback", "--wait", "--timeout", String(WAIT_MS / 1000)]);
    expect(r.code).toBe(0);
    const lines = r.out.split("\n").filter(Boolean);
    expect(lines).toHaveLength(1);
    expect(this.feedback()).toEqual([]);
    return JSON.parse(lines[0]!);
  }
  async pollFeedback(session?: string): Promise<any[]> {
    const end = Date.now() + WAIT_MS;
    for (;;) {
      const items = this.feedback(session);
      if (items.length) return items;
      if (Date.now() > end) throw new Error("no feedback arrived");
      await Bun.sleep(25);
    }
  }
  docIds(session = "agent-a"): string[] {
    const dir = join(this.home, session, "docs");
    return existsSync(dir)
      ? readdirSync(dir)
          .map((f) => f.replace(/\.json$/, ""))
          .sort()
      : [];
  }

  viewer(opts: { cols?: number; rows?: number; args?: string[]; env?: Env } = {}): Viewer {
    const name = `v${++this.panes}`;
    const prefix = Object.entries(opts.env ?? {})
      .map(([k, v]) => (v === undefined ? `-u ${k}` : `${k}=${v}`))
      .join(" ");
    const cmd = `${prefix ? `env ${prefix} ` : ""}${[...PAIRTTY, "view", ...(opts.args ?? [])].join(" ")}; echo VIEWER-EXITED $?; cat -v`;
    const r = this.tmux("new-session", "-d", "-s", name, "-x", String(opts.cols ?? 100), "-y", String(opts.rows ?? 30), cmd);
    if (r.code !== 0) throw new Error(`tmux: ${r.err}`);
    return new Viewer(this, name);
  }
  pane(cmd: string, cols = 80, rows = 20): Pane {
    const name = `p${++this.panes}`;
    this.tmux("new-session", "-d", "-s", name, "-x", String(cols), "-y", String(rows), cmd);
    return new Pane(this, name);
  }
  /** `cmd` replaces the `pairtty mcp` argv, for a server started under a wrapper. */
  mcp(opts: { env?: Env; cmd?: string[] } = {}): McpClient {
    const proc = Bun.spawn(opts.cmd ?? [...PAIRTTY, "mcp"], { env: { ...this.env, ...opts.env }, cwd: ROOT, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    this.procs.push(proc);
    return new McpClient(proc);
  }

  file(rel: string, content: string): string {
    const p = join(this.home, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
    return p;
  }
  /**
   * A stand-in for herdr, for HERDR_BIN_PATH. It logs each call's argv, answers `pane split` the way
   * herdr 0.9.5 does, and runs `pane run`'s command in a new pane of this sandbox's tmux server with
   * the split's `--env`, the way herdr types it into the new pane's shell. With `fail`, split fails as
   * herdr does for a pane that does not exist. With `stall`, run starts nothing, like a viewer still starting.
   */
  fakeHerdr(opts: { fail?: boolean; stall?: boolean } = {}): { bin: string; calls(): string[][]; pane(id: string): Pane } {
    const log = join(this.home, "herdr-calls.jsonl");
    const bin = this.file("fake-herdr.ts", FAKE_HERDR);
    chmodSync(bin, 0o755);
    this.env.FAKE_HERDR_LOG = log;
    this.env.FAKE_HERDR_TMUX = this.sock;
    if (opts.fail) this.env.FAKE_HERDR_FAIL = "1";
    if (opts.stall) this.env.FAKE_HERDR_STALL = "1";
    return {
      bin,
      calls: () =>
        existsSync(log)
          ? readFileSync(log, "utf8")
              .split("\n")
              .filter(Boolean)
              .map((l) => JSON.parse(l))
          : [],
      pane: (id: string) => new Pane(this, `herdr-${id.replace(/\W/g, "_")}`),
    };
  }
  /**
   * A stand-in for zellij, WezTerm's `wezterm` or kitty's `kitten`. It logs each call's argv and runs the
   * argv after `--` in a new session `mux-<id>` of this sandbox's tmux server, ids counting from 8.
   * With `printsId` it prints the id, as `wezterm cli split-pane` and `kitten @ launch` do.
   * With `fail`, a call that opens a pane prints that to stderr and exits 1.
   */
  fakeMultiplexer(opts: { printsId?: boolean; fail?: string } = {}): { bin: string; calls(): string[][]; pane(id: string): Pane } {
    const log = join(this.home, "mux-calls.jsonl");
    const bin = this.file("fake-mux.ts", FAKE_MUX);
    chmodSync(bin, 0o755);
    this.env.FAKE_MUX_LOG = log;
    this.env.FAKE_MUX_TMUX = this.sock;
    if (opts.printsId) this.env.FAKE_MUX_PRINTS_ID = "1";
    if (opts.fail) this.env.FAKE_MUX_FAIL = opts.fail;
    return {
      bin,
      calls: () =>
        existsSync(log)
          ? readFileSync(log, "utf8")
              .split("\n")
              .filter(Boolean)
              .map((l) => JSON.parse(l))
          : [],
      pane: (id: string) => new Pane(this, `mux-${id}`),
    };
  }
  /** The viewer files in `viewers/`, live or stale. */
  viewers(): { pid: number; session: string }[] {
    const dir = join(this.home, "viewers");
    return existsSync(dir)
      ? readdirSync(dir)
          .filter((f) => f.endsWith(".json"))
          .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")))
      : [];
  }
  appendFeedback(session: string, item: object) {
    mkdirSync(join(this.home, session), { recursive: true });
    appendFileSync(join(this.home, session, "feedback.jsonl"), JSON.stringify(item) + "\n");
  }
  sessions(): string[] {
    if (!existsSync(this.home)) return [];
    return readdirSync(this.home, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(this.home, d.name, "docs")) && readdirSync(join(this.home, d.name, "docs")).length > 0)
      .map((d) => d.name)
      .sort();
  }
  dispose() {
    for (const p of this.procs) p.kill();
    this.tmux("kill-server");
    rmSync(join(process.env.TMUX_TMPDIR ?? "/tmp", `tmux-${process.getuid!()}`, this.sock), { force: true });
    rmSync(this.home, { recursive: true, force: true });
  }
}

export function useSandbox(): { readonly current: Sandbox } {
  const holder: { current: Sandbox } = { current: undefined as never };
  beforeEach(() => {
    holder.current = new Sandbox();
  });
  afterEach(() => holder.current.dispose());
  return holder;
}
