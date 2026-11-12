#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { agentSessionName, clearSession, session, takeFeedback, waitFeedback, type Session } from "@pairtty/store/store";

const USAGE = `pairtty: generative UI for coding agents, OpenUI Lang drawn in the terminal

  pairtty show [file|-] [--title T]   validate and store a doc (shown in a running viewer)
  pairtty view                        open the viewer in this terminal (s switches session)
  pairtty feedback [--wait] [--timeout S] [--peek]
                                    print unconsumed feedback as JSON lines
  pairtty guide                       print the OpenUI Lang guide for the components
  pairtty clear                       remove all docs and feedback for this session
  pairtty mcp                         stdio MCP server (render_ui, get_ui_guide, await_feedback, clear_ui)

  Each agent draws in its own session, named after its terminal pane (HERDR_PANE_ID or
  TMUX_PANE). --session NAME or PAIRTTY_SESSION overrides it. \`pairtty view\` opens on the
  session drawn most recently unless --session pins one.`;

function fail(message: string): never {
  console.error(`pairtty: ${message}`);
  process.exit(1);
}

type Flags = { positional: string[]; flags: Map<string, string | true> };
function parseArgs(argv: string[]): Flags {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2) as [string, string?];
      if (v !== undefined) flags.set(k, v);
      else if (["session", "title", "timeout"].includes(k) && argv[i + 1] !== undefined) flags.set(k, argv[++i]!);
      else flags.set(k, true);
    } else positional.push(a);
  }
  return { positional, flags };
}

// Commands that render or validate load React, Ink and react-lang; feedback and clear do not.
const commands: Record<string, (f: Flags, ch: Session) => Promise<void> | void> = {
  async show(f, ch) {
    const { showSource } = await import("./show.ts");
    const { formatErrors } = await import("@pairtty/ui/lang");
    const file = f.positional[0] ?? "-";
    const name = file === "-" ? "<stdin>" : file;
    let source: string;
    try {
      source = readFileSync(file === "-" ? 0 : file, "utf8");
    } catch (e) {
      fail(`cannot read ${name}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
    }
    const title = f.flags.get("title");
    const r = showSource(ch, source, { baseDir: file === "-" ? process.cwd() : dirname(resolve(file)), title: typeof title === "string" ? title : undefined });
    if (!r.ok) {
      console.error(formatErrors(r.errors).replace(/^/gm, `${name}:`));
      process.exit(1);
    }
    for (const w of r.warnings) console.error(`${name}:${w.line}: warning: ${w.message}`);
    const v = r.viewer;
    console.log(
      v === "here"
        ? `shown ${r.doc.id} in the open viewer`
        : v === "none"
          ? `stored ${r.doc.id}; no viewer is open (run \`pairtty view\` in a pane to see it)`
          : `stored ${r.doc.id} in session ${ch.name}; the open viewer is on ${v.other} (press s there to switch)`,
    );
  },
  async view(f) {
    const { runViewer } = await import("@pairtty/viewer/tui");
    const pin = f.flags.get("session");
    const name = (typeof pin === "string" && pin) || process.env.PAIRTTY_SESSION;
    await runViewer(name ? agentSessionName(name) : null);
  },
  async feedback(f, ch) {
    const consume = !f.flags.has("peek");
    const seconds = Number(f.flags.get("timeout") ?? 600);
    if (f.flags.get("timeout") === true || !Number.isFinite(seconds) || seconds < 0) fail(`--timeout needs a number of seconds, got ${f.flags.get("timeout")}`);
    const items = f.flags.has("wait") ? await waitFeedback(ch, seconds * 1000, { consume }) : takeFeedback(ch, consume);
    for (const it of items) console.log(JSON.stringify(it));
    if (f.flags.has("wait") && !items.length) process.exit(2);
  },
  async guide() {
    const { guide } = await import("@pairtty/ui/guide");
    process.stdout.write(guide());
  },
  clear(_f, ch) {
    clearSession(ch);
    console.log(`cleared session ${ch.name}`);
  },
  async mcp(_f, ch) {
    const { runMcp } = await import("./mcp.ts");
    await runMcp(ch);
  },
};

if (import.meta.main) {
  const [cmd, ...rest] = process.argv.slice(2);
  const run = cmd ? commands[cmd] : undefined;
  if (!run) {
    console.log(USAGE);
    process.exit(cmd && !["help", "--help", "-h"].includes(cmd) ? 1 : 0);
  }
  const f = parseArgs(rest);
  const name = f.flags.get("session");
  let ch: Session;
  try {
    ch = session(agentSessionName(typeof name === "string" ? name : undefined));
  } catch (e) {
    fail((e as Error).message);
  }
  await run(f, ch);
}
