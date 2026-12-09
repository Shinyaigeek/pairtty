#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { agentSessionName, clearSession, session } from "@pairtty/store/session/session.repository";
import { takeFeedback, waitFeedback } from "@pairtty/store/feedback/feedback.repository";
import type { Session } from "@pairtty/store/session/session.model";
import type { Shown } from "./show/show.model.ts";
import { version } from "../package.json" with { type: "json" };

const USAGE = `pairtty ${version}: generative UI for coding agents, OpenUI Lang drawn in the terminal

  pairtty show [file|-] [--title T] [--replace ID]
                                    validate and store a doc (shown in a running viewer),
                                    or with --replace redraw doc ID in place instead of adding one
  pairtty show --stream [--title T] [--replace ID]
                                    draw a program as it arrives on stdin, chunk by chunk,
                                    and validate it when stdin ends
  pairtty view                        open the viewer in this terminal (s switches session)
  pairtty feedback [--wait] [--timeout S] [--peek]
                                    print unconsumed feedback as JSON lines
  pairtty guide                       print the OpenUI Lang guide for the components
  pairtty clear                       remove all docs and feedback for this session
  pairtty prune [--older-than 7d] [--dry-run]
                                    remove sessions and docs idle for longer than that (30m, 12h, 7d)
  pairtty mcp                         stdio MCP server (render_ui, get_ui_guide, await_feedback, clear_ui)
  pairtty config                      check the config file and print what it turns on and off
  pairtty update [--version vX.Y.Z]   replace this binary with the latest release, or the one named
  pairtty licenses                    print the licenses of pairtty, Bun and the npm packages in this binary

  Each agent draws in its own session, named after its terminal pane (HERDR_PANE_ID, TMUX_PANE,
  ZELLIJ_PANE_ID, WEZTERM_PANE or KITTY_WINDOW_ID), else after the Claude Code process it runs
  under (claude-<pid>), else default.
  --session NAME or PAIRTTY_SESSION overrides it. \`pairtty view\` opens on the
  session drawn most recently unless --session pins one.

  The config file ($PAIRTTY_CONFIG, else $XDG_CONFIG_HOME/pairtty/config.toml) can turn
  components off, add your own, pick the viewer's theme, and have show open a viewer in a new pane
  of herdr, tmux, zellij, WezTerm or kitty when none shows its session.`;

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
      else if (["session", "title", "timeout", "version", "older-than", "replace"].includes(k) && argv[i + 1] !== undefined) flags.set(k, argv[++i]!);
      else flags.set(k, true);
    } else positional.push(a);
  }
  return { positional, flags };
}

async function config() {
  const { formatConfigErrors } = await import("./config/config.model.ts");
  const { loadConfig } = await import("./config/config.usecase.ts");
  const r = loadConfig();
  if (!r.ok) {
    console.error(formatConfigErrors(r).replace(/^/gm, "pairtty: "));
    process.exit(1);
  }
  return r.config;
}

// Commands that render or validate load React, Ink and react-lang; feedback and clear do not.
type Stdin = () => AsyncIterable<Uint8Array>;

// A stream that is killed would leave its doc marked as streaming for good, so a signal ends the input and the doc is stored as it ends.
const SIGNAL_EXIT = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;
type Signal = keyof typeof SIGNAL_EXIT;
const interrupted = () => new Promise<Signal>((resolve) => (Object.keys(SIGNAL_EXIT) as Signal[]).forEach((sig) => process.once(sig, () => resolve(sig))));

const commands: Record<string, (f: Flags, ch: Session, stdin: Stdin) => Promise<void> | void> = {
  async show(f, ch, stdin) {
    const { docToReplace, showSource } = await import("./show/show.usecase.ts");
    const { showLine } = await import("./show/show.view.ts");
    const { formatErrors } = await import("@pairtty/ui/lang/lang.model");
    const id = f.flags.get("replace");
    if (id === true) fail("--replace needs a doc id");
    const found = id === undefined ? undefined : docToReplace(ch, id);
    if (found && "error" in found) fail(found.error);
    const replace = found?.doc;
    const file = f.positional[0] ?? "-";
    const name = file === "-" ? "<stdin>" : file;
    const title = f.flags.get("title");
    const opts = { baseDir: file === "-" ? process.cwd() : dirname(resolve(file)), title: typeof title === "string" ? title : undefined, replace };
    let r: Shown;
    let cut: Signal | undefined;
    if (f.flags.has("stream")) {
      if (file !== "-") fail(`--stream draws a program as it arrives on stdin, and ${file} is already whole; run \`pairtty show ${file}\` or pipe it in`);
      const { endedBy, showStream } = await import("./show/stream.usecase.ts");
      const signal = interrupted();
      void signal.then((sig) => (cut = sig));
      r = await showStream(ch, endedBy(stdin(), signal), opts, await config());
    } else {
      let source: string;
      try {
        source = readFileSync(file === "-" ? 0 : file, "utf8");
      } catch (e) {
        fail(`cannot read ${name}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
      }
      r = showSource(ch, source, opts, await config());
    }
    if (!r.ok) {
      console.error(formatErrors(r.errors).replace(/^/gm, `${name}:`));
      process.exit(1);
    }
    for (const w of r.warnings) console.error(`${name}:${w.line}: warning: ${w.message}`);
    console.log(showLine(ch, r.doc.id, r.viewer, r.replaced));
    if (cut) console.error(`pairtty: ${cut} ended the stream before stdin did; the doc holds what had arrived`);
    // After a signal ended the stream, stdin is still open and would keep the process alive.
    if (f.flags.has("stream")) process.exit(cut ? SIGNAL_EXIT[cut] : 0);
  },
  async view(f) {
    const { runViewer } = await import("@pairtty/viewer/tui.command");
    const { themeSetting } = await import("@pairtty/viewer/theme.model");
    const pin = f.flags.get("session");
    const name = (typeof pin === "string" && pin) || process.env.PAIRTTY_SESSION;
    const theme = themeSetting(process.env.PAIRTTY_THEME, (await config()).theme);
    if (!theme.ok) fail(theme.error);
    await runViewer(name ? agentSessionName(name) : null, theme.theme);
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
    const { guide } = await import("@pairtty/ui/guide.view");
    process.stdout.write(guide((await config()).components));
  },
  async config() {
    const c = await config();
    const { configSummary } = await import("./config/config.usecase.ts");
    console.log(`${c.path}\nok: ${configSummary(c)}`);
  },
  clear(_f, ch) {
    clearSession(ch);
    console.log(`cleared session ${ch.name}`);
  },
  async update(f) {
    const pin = f.flags.get("version");
    const { isVersion } = await import("./version/version.model.ts");
    const { pluginVersion } = await import("./version/version.repository.ts");
    if (pin !== undefined && (pin === true || !isVersion(pin))) fail(`--version needs a release like v0.2.0, got ${pin === true ? "nothing" : pin}`);
    const { runUpdate } = await import("./update/update.repository.ts");
    process.exit(await runUpdate(version, pin, pluginVersion()));
  },
  async prune(f, ch) {
    const { formatDuration, parseDuration } = await import("@pairtty/store/prune/prune.model");
    const { prune } = await import("@pairtty/store/prune/prune.usecase");
    const given = f.flags.get("older-than");
    const ms = given === undefined ? (await config()).store.olderThanMs : parseDuration(String(given));
    if (ms === null) fail(`--older-than needs a duration like 30m, 12h or 7d${given === true ? "" : `, got ${given}`}`);
    const dryRun = f.flags.has("dry-run");
    const pruned = prune({ olderThanMs: ms, callerSession: ch.name, dryRun });
    const verb = dryRun ? "would remove" : "removed";
    const docs = (n: number) => `${n} doc${n === 1 ? "" : "s"}`;
    for (const p of pruned)
      console.log(p.whole ? `${verb} session ${p.session} (${docs(p.docs.length)})` : `${verb} ${docs(p.docs.length)} from session ${p.session}`);
    if (!pruned.length) console.log(`no session or doc is idle for longer than ${formatDuration(ms)}`);
  },
  async licenses() {
    const { default: notices } = await import("../../../THIRD_PARTY_LICENSES.md", { with: { type: "text" } });
    process.stdout.write(notices);
  },
  async mcp(_f, ch) {
    const { runMcp } = await import("./mcp.command.ts");
    await runMcp(ch);
  },
};

export async function main(argv: string[], stdin: Stdin = () => Bun.stdin.stream()) {
  const [cmd, ...rest] = argv;
  if (cmd === "--version" || cmd === "-v") {
    const { compareVersions } = await import("./version/version.model.ts");
    const { pluginVersion } = await import("./version/version.repository.ts");
    const plugin = pluginVersion();
    console.log(version);
    if (plugin) console.log((compareVersions(version, plugin) ?? 0) < 0 ? `plugin ${plugin} (newer; run pairtty update)` : `plugin ${plugin}`);
    process.exit(0);
  }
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
  await run(f, ch, stdin);
}

if (import.meta.main) await main(process.argv.slice(2));
