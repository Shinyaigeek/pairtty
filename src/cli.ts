#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { channel, clearChannel, takeFeedback, waitFeedback, type Channel } from "./store.ts";

const USAGE = `pairtty: generative UI for coding agents, OpenUI Lang drawn in the terminal

  pairtty show [file|-] [--title T]   validate and store a doc (shown in a running viewer)
  pairtty view                        open the viewer in this terminal
  pairtty feedback [--wait] [--timeout S] [--peek]
                                    print unconsumed feedback as JSON lines
  pairtty guide                       print the OpenUI Lang guide for the components
  pairtty clear                       remove all docs and feedback for the channel
  pairtty mcp                         stdio MCP server (render_ui, get_ui_guide, await_feedback, clear_ui)

  --channel NAME (or PAIRTTY_CHANNEL) selects a channel; default "default".`;

type Flags = { positional: string[]; flags: Map<string, string | true> };
function parseArgs(argv: string[]): Flags {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2) as [string, string?];
      if (v !== undefined) flags.set(k, v);
      else if (["channel", "title", "timeout"].includes(k) && argv[i + 1] !== undefined) flags.set(k, argv[++i]!);
      else flags.set(k, true);
    } else positional.push(a);
  }
  return { positional, flags };
}

// Commands that render or validate load React, Ink and react-lang; feedback and clear do not.
const commands: Record<string, (f: Flags, ch: Channel) => Promise<void> | void> = {
  async show(f, ch) {
    const { showSource } = await import("./show.ts");
    const { formatErrors } = await import("./lang.ts");
    const file = f.positional[0] ?? "-";
    const name = file === "-" ? "<stdin>" : file;
    const source = file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8");
    const title = f.flags.get("title");
    const r = showSource(ch, source, { baseDir: file === "-" ? process.cwd() : dirname(resolve(file)), title: typeof title === "string" ? title : undefined });
    if (!r.ok) {
      console.error(formatErrors(r.errors).replace(/^/gm, `${name}:`));
      process.exit(1);
    }
    for (const w of r.warnings) console.error(`${name}:${w.line}: warning: ${w.message}`);
    console.log(r.viewer ? `shown ${r.doc.id} in the open viewer` : `stored ${r.doc.id}; no viewer is open (run \`pairtty view\` in a pane to see it)`);
  },
  async view(_f, ch) {
    const { runViewer } = await import("./viewer/tui.ts");
    await runViewer(ch);
  },
  async feedback(f, ch) {
    const timeout = Number(f.flags.get("timeout") ?? 600) * 1000;
    const items = f.flags.has("wait") ? await waitFeedback(ch, timeout) : takeFeedback(ch, !f.flags.has("peek"));
    for (const it of items) console.log(JSON.stringify(it));
    if (f.flags.has("wait") && !items.length) process.exit(2);
  },
  async guide() {
    const { guide } = await import("./guide.ts");
    process.stdout.write(guide());
  },
  clear(_f, ch) {
    clearChannel(ch);
    console.log(`cleared channel ${ch.name}`);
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
  const name = f.flags.get("channel");
  await run(f, channel(typeof name === "string" ? name : undefined));
}
