<picture><source media="(prefers-color-scheme: dark)" srcset="site/src/logo-dark.svg"><img src="site/src/logo-light.svg" alt="pairtty" width="216" height="42"></picture>

pairtty is a screen you and your coding agent share in the terminal. The agent draws diagrams, tables, charts, diffs and questions in a pane next to it. You click an answer, comment on a block or ask something back, and the agent gets it right away.

![On the left, a person asks their coding agent to draw a request path and a table and to ask which option to wire up. On the right, pairtty view shows the diagram, the table and the question with Postgres picked.](docs/screenshots/pair.svg)

You type on the left, in your agent. The agent draws on the right, in `pairtty view`, and reads back what you click there.

The same content, one page per section, is at [shinyaigeek.github.io/pairtty](https://shinyaigeek.github.io/pairtty/).

### Try it

You need no agent to see it work. Install the binary, then use two panes:

```sh
npm install -g pairtty         # or Homebrew or install.sh: see Install
pairtty view                   # pane 1: the viewer
echo 'root = Choice("Ship it?", ["Yes", "Wait"])' | pairtty show   # pane 2: draw a question
pairtty feedback --wait        # pane 2: waits for your answer
```

Click `Yes` and then `[Send]` in the viewer, or press Tab and Enter. `feedback` prints the answer as one line of JSON:

```
{"docId":"0mxlbslmk-000000eazb","statementId":"root","kind":"choice","value":["Yes"],"statement":"root = Choice(\"Ship it?\", [\"Yes\", \"Wait\"])","at":"2026-12-13T04:10:27.785Z"}
```

An agent does the same three things: it writes a program, pairtty draws it, and the agent reads what you clicked. [Agents](#agents) says how to give your agent the skill. In a checkout of this repository, `pairtty show examples/diagram.oui` draws a larger doc.

pairtty never opens a pane, window or browser on its own unless the [config file](#config) tells it to. With no viewer running, `pairtty show` stores the doc and says so, and the viewer shows it when you start one.

The agent writes [OpenUI Lang](https://openui.com), the language thesys' OpenUI defines for generative UI. pairtty draws it with thesys' own `@openuidev/react-lang` `Renderer` and runs its actions with `@openuidev/lang-core`. Every component is an [Ink](https://github.com/vadimdemedes/ink) component, and there is no pairtty DSL.

## Install

pairtty is one binary for Linux and macOS, on x64 and arm64. Pick one:

```sh
npm install -g pairtty
brew install Shinyaigeek/tap/pairtty
curl -fsSL https://raw.githubusercontent.com/Shinyaigeek/pairtty/main/install.sh | sh
```

- npm needs Node 18 or newer, at install time only. pnpm, bun and yarn work the same way.
- `install.sh` is about 50 lines: it downloads the binary into `~/.local/bin` and checks it against the release's `.sha256` file. You can do the same by hand from the [latest release](https://github.com/Shinyaigeek/pairtty/releases/latest).
- The Linux binary needs glibc 2.17 or newer. On Alpine, build from source.

To update, run `npm install -g pairtty@latest`, `brew upgrade pairtty`, or `pairtty update` for a binary that `install.sh` or you put in place.

### From source

Requires Bun 1.4.5 or newer.

```sh
bun install
bun run build                  # writes dist/pairtty
ln -s "$PWD/dist/pairtty" ~/.local/bin/pairtty
```

[docs/reference.md](docs/reference.md#install) has every install path in full, pinning a version and how `pairtty update` works.

## Agents

An agent uses pairtty when it has the pairtty skill, which tells it when to draw and how. Install the binary first.

In Claude Code, install the plugin. It brings the skill and the MCP server (`render_ui`, `get_ui_guide`, `await_feedback`, `clear_ui`):

```
/plugin install pairtty --marketplace Shinyaigeek/pairtty
```

Other agents that read Agent Skills (Codex, Gemini CLI, opencode, pi) use the same skill through the CLI:

```sh
mkdir -p ~/.agents/skills/pairtty
curl -fsSL https://raw.githubusercontent.com/Shinyaigeek/pairtty/main/skills/pairtty/SKILL.md -o ~/.agents/skills/pairtty/SKILL.md
```

An agent that takes MCP servers and not skills can run `pairtty mcp` as a stdio server.

[docs/reference.md](docs/reference.md#agents) has what the MCP tools return and how the plugin and the binary stay in step.

## Use

```sh
pairtty view                     # in the pane where you want to see things
pairtty show examples/diagram.oui
echo 'root = Callout("Deploy finished", "success")' | pairtty show
pairtty feedback --wait          # block until you answer, comment or ask in the viewer
```

| Command                            | What it does                                                              |
| ---------------------------------- | ------------------------------------------------------------------------- |
| `pairtty view`                     | The viewer. Shows the newest doc and follows new ones.                    |
| `pairtty show [file]`              | Check and store a doc. Errors print as `file:line: message` and exit 1.   |
| `pairtty show --replace ID [file]` | Redraw doc `ID` in place, for progress and status.                        |
| `pairtty show --stream`            | Draw a program as it arrives on stdin.                                    |
| `pairtty feedback [--wait]`        | Print your answers, comments and questions as JSON lines, each once.      |
| `pairtty guide`                    | The OpenUI Lang guide: every component with its arguments and an example. |
| `pairtty clear` / `pairtty prune`  | Delete this session's docs, or the sessions idle for longer than 7 days.  |
| `pairtty mcp`                      | Stdio MCP server for agents.                                              |
| `pairtty config`                   | Check the [config file](#config).                                         |
| `pairtty update`                   | Replace this binary with the latest release.                              |

`pairtty` alone lists every command and its flags.

Each agent draws in its own session, named after its terminal pane, so two agents never overwrite each other's docs or read each other's feedback. A viewer shows one session at a time; press `s` to switch. State lives in `~/.pairtty/<session>/`, and there is no daemon.

[docs/reference.md](docs/reference.md#use) has sessions, pruning, what `show` prints, the text field's keys and how a stream behaves.

### Streaming

`pairtty show --stream` draws a program while it is still being written, for example the output of a model piped in. Every frame is a valid page of what has arrived, and the program is checked as a whole when stdin ends. To watch it with a file:

```sh
while IFS= read -r line; do printf '%s\n' "$line"; sleep 0.1; done < examples/structured.oui | pairtty show --stream
```

`render_ui` does not stream, because an MCP tool call delivers its arguments whole.

### Viewer: mouse and keys

The viewer works with the mouse alone, and every action also has a key. To select text, drag over it: the release copies it. `PAIRTTY_MOUSE=0` leaves the mouse to the terminal, and `PAIRTTY_THEME` is `auto`, `dark` or `light`.

| Mouse                                                           | Action                                                     |
| --------------------------------------------------------------- | ---------------------------------------------------------- |
| Wheel                                                           | Scroll three lines                                         |
| Click a block                                                   | Focus it (the innermost block under the pointer)           |
| `💬` at the right edge of the hovered or focused block          | Open a comment box under the block                         |
| Click a Choice option, then `[Send]`                            | Pick it (toggle it in a multi Choice), then send           |
| Click a Choice's other option                                   | Type the answer into the field it opens                    |
| Click an Input field, or its `✓ sent` line to change the answer | Type into it                                               |
| `[Send]` / `[Cancel]` under a box                               | Send / discard it                                          |
| Footer `[Prev]` `[Next]` `[Ask]` `[Unfocus]`                    | Previous / next doc, ask the agent a question, clear focus |
| Footer `[History]`, then a row of the list                      | Open the list of this session's docs, then open that doc   |
| Drag over text                                                  | Select it; the release copies it to the clipboard          |

| Key                        | Action                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `j` / `k`, arrows          | Scroll one line                                                                      |
| PgDn / PgUp, `space` / `b` | Scroll one page                                                                      |
| `g` / `G`, Home / End      | Top / bottom                                                                         |
| `[` / `]`                  | Previous / next doc in history                                                       |
| `h`                        | Open the history list (`j` / `k` move, Enter opens, Esc or `h` closes)               |
| `/`                        | Search the drawn text of the doc (Enter keeps the matches, Esc clears them)          |
| `n` / `N`                  | Next / previous match                                                                |
| Tab / Shift-Tab            | Focus the next / previous statement                                                  |
| `c`                        | Comment on the focused statement (the whole doc, as `root`, when nothing is focused) |
| `a`                        | Ask the agent a free-form question                                                   |
| `y`                        | Copy the focused statement's text (the whole doc when nothing is focused)            |
| arrows, `space`, Enter     | On a focused Choice: move, select, send; on its other option, start typing           |
| Enter                      | On a focused Input: start typing                                                     |
| Esc                        | Unfocus                                                                              |
| `q`                        | Quit and restore the terminal                                                        |

While you read an older doc or type in a box, a new doc does not pull you away. The footer says how many are newer, and `]` gets there.

## OpenUI Lang

A program is one statement per line, and `root` is the entry point. Statement names are what you focus, comment on and answer, so they come back in feedback as `statementId`.

```
title = "Pick a database"
root = Stack([context, pick_db])
context = Text("Session store: ~2k writes/s, 24h TTL.")
pick_db = Choice("Which one should I wire up?", ["Redis", "Postgres"])
```

Arguments are positional, and `null` skips an optional one. An argument may be an expression: operators, `cond ? a : b`, `{key: value}` objects, `$state` variables and `@` built-ins such as `@Count`.

Components, grouped as in `examples/`:

- Layout: `Stack`, `Row` (columns that stack when narrow), `Card`, `Heading`, `Text`, `Separator`, `Callout` (info, warn, error, success), `Markdown` (headings, paragraphs, bullet and numbered lists, fenced code, blockquotes, rules and pipe tables from one Markdown string).
- Structured: `Table`, `List`, `KV`, `Steps` (done, doing, todo, failed), `Tree`, `Compare`.
- Diagram: `Flow`, a layered box-and-arrow diagram, top-down or left-to-right, with edge labels.
- Charts: `BarChart`, `Sparkline`, `LineChart` (braille), `Progress`.
- Code: `Code` with light highlighting, `Diff` for unified diffs.
- Media: `Image` for PNG files.
- Interactive: `Choice`, single or multi, with an optional free-text other, and `Input`, a free-text answer. Either can bind a `$variable` and run an action. Any statement can take a comment.

<details>
<summary>Each group as the viewer draws it, 100 columns wide</summary>

Layout, `examples/layout.oui`:

![Layout components in pairtty view](docs/screenshots/layout.svg)

Structured, `examples/structured.oui`:

![Structured components in pairtty view](docs/screenshots/structured.svg)

Diagram, `examples/diagram.oui`. At 100 columns the left-to-right pipeline does not fit, so it is drawn top-down:

![Two Flow diagrams in pairtty view](docs/screenshots/diagram.svg)

Charts, `examples/charts.oui`:

![Charts in pairtty view](docs/screenshots/charts.svg)

Code, `examples/code.oui`:

![Code and Diff in pairtty view](docs/screenshots/code.svg)

Media, `examples/media.oui`, in a terminal without kitty graphics:

![The Image placeholder box in pairtty view](docs/screenshots/media.svg)

Interactive, `examples/interactive.oui`:

![Choice and Input in pairtty view](docs/screenshots/interactive.svg)

</details>

`pairtty guide` lists every argument with its type, description and an example. It is what the agent reads.

### State and actions

`Choice` and `Input` take two more optional arguments, last: `value`, a `$variable` that takes the answer, and `action`, an OpenUI `Action([...])` plan. thesys' runtime runs the plan, and the viewer draws the doc again with the new values.

```
$tab = "plan"
root = Stack([tab, body])
tab = Choice("Show:", ["plan", "risks"], null, null, $tab, Action([]))
body = $tab == "risks" ? risks : plan
plan = Steps([["Build", "done"], ["Migrate", "doing"]])
risks = List(["Locks the users table for a minute"])
```

- Only `@ToAssistant("message", context)` reaches the agent. A plan without one, such as `Action([])`, stays in the viewer, and its `Choice` acts on each pick with no `[Send]`.
- `@Set` and `@Reset` change state. `@OpenUrl` is shown and copied, never opened.
- pairtty calls no tools: a `Query` keeps its defaults and `@Run` stops the plan.
- Without `action`, the answer reaches the agent as plain [feedback](#feedback).

### Errors

`show` and `render_ui` refuse a program with any error and name the line, so the agent fixes it before you see a page with a part missing:

```
<stdin>:2: unknown component `Txet` (did you mean Text?); run `pairtty guide` for the list
<stdin>:1: `intro` is not defined (did you mean intor?)
<stdin>:3: Steps argument `steps[0][1]`: Invalid option: expected one of "done"|"doing"|"todo"|"failed"
<stdin>:2: OpenUI Lang has no named arguments (`key: value`); pass arguments by position and use null to skip an optional one
```

[docs/reference.md](docs/reference.md#openui-lang) has string escapes, what `Markdown` supports and how a program is checked.

## Feedback

The viewer appends what you do to `~/.pairtty/<session>/feedback.jsonl`. `pairtty feedback` and the MCP `await_feedback` tool deliver each item once.

```json
{"docId":"0mw21ani8-0hxa7","statementId":"pick_db","kind":"choice","value":["Postgres"],"statement":"pick_db = Choice(\"Which one should I wire up?\", [\"Redis\", \"Postgres\"])","title":"Pick a database","at":"2026-11-04T11:29:16.216Z"}
{"docId":"0mw21ani8-0hxa7","statementId":"ttl","kind":"input","text":"48h","statement":"ttl = Input(\"What TTL?\", \"e.g. 24h\")","title":"Pick a database","at":"..."}
{"docId":"0mw21ani8-0hxa7","statementId":"context","kind":"comment","text":"5k writes/s, not 2k","statement":"context = Text(\"Session store: ~2k writes/s, 24h TTL.\")","title":"Pick a database","at":"..."}
{"docId":"0mw21ani8-0hxa7","kind":"ask","text":"why not both?","title":"Pick a database","at":"..."}
```

`statement` is the statement's source and `title` is the doc's title, so an agent whose context no longer holds the doc can still tell what a comment corrects. An answer sent by a `@ToAssistant` step also carries `message`, `context` and `state`, the doc's `$` variables.

[docs/reference.md](docs/reference.md#feedback) has every field of a feedback item.

## Config

pairtty reads `$PAIRTTY_CONFIG`, else `${XDG_CONFIG_HOME:-~/.config}/pairtty/config.toml`. Without the file, every built-in component is on and pairtty never opens a viewer. `pairtty config` checks the file.

```toml
[components]
only = ["Stack", "Heading", "Text", "Table", "Callout"] # optional: the built-ins to keep
exclude = ["Image"] # optional: applied after only

[[components.define]]
name = "Risk"
description = "A risk the user should weigh, with how bad it is."
args = [{ name = "text", type = "string", description = "what can go wrong" }, { name = "severity", type = '"warn" | "error"', optional = true }]
body = 'Callout(text, severity)'
example = 'root = Risk("The migration locks the users table", "error")'

[viewer]
open = "pane" # "never" (the default), "pane", or one of "herdr", "tmux", "zellij", "wezterm", "kitty"
direction = "right" # where the new pane goes: right or down
ratio = 0.4 # optional: the new pane's share of the split
focus = false # whether the new pane takes focus
theme = "auto" # "auto" (the default), "dark" or "light": the viewer's colours

[store]
prune = "7d" # how long a session or doc stays idle before the daily prune removes it; false turns the daily prune off
```

- `[components]` turns built-ins off and defines your own. A custom component is a macro: each call is replaced by its `body` before the program is checked.
- `[viewer] open` lets a render that finds no viewer split the agent's pane and start one there. It works inside herdr, tmux, zellij, WezTerm and kitty (kitty needs `allow_remote_control yes`). Elsewhere you run `pairtty view` yourself.
- `[store] prune` is how long an idle session or doc is kept.

[docs/reference.md](docs/reference.md#config) has custom components and what `open` does in each multiplexer.

## OpenUI conformance

`pairtty view` is not a conforming OpenUI client. It draws OpenUI Lang with its own component library, only `Choice` and `Input` take input, and it calls no tools. What passes the spec's fixtures is the parser pairtty ships, thesys' `@openuidev/lang-core`, and for level 2 a test host in `packages/conformance`, not the viewer. `bun run conformance` runs the fixtures at a pinned commit, and CI fails when a case fails or this table is stale.

<!-- conformance:start -->

Fixtures: [`spec/fixtures/1.0`](https://github.com/thesysdev/openui/tree/41b22dd83c86d4745ef11a7e20262d50be08acba/spec/fixtures/1.0) of `thesysdev/openui` at commit `41b22dd`.

| Area       | Level 1: program (lang-core) | Level 2: interaction (test host) |
| ---------- | ---------------------------- | -------------------------------- |
| actions    | 10 / 10                      | 9 / 9                            |
| editing    | 5 / 5                        |                                  |
| entry      | 7 / 7                        |                                  |
| errors     | 12 / 12                      |                                  |
| evaluation | 9 / 9                        |                                  |
| grammar    | 7 / 7                        |                                  |
| state      | 5 / 5                        | 3 / 3                            |
| streaming  | 4 / 4                        |                                  |
| **Total**  | **59 / 59**                  | **12 / 12**                      |

<!-- conformance:end -->

[docs/conformance.md](docs/conformance.md) says what each level measures and goes through the spec's client checklist item by item.

## Limits

- The viewer calls no tools and has no forms. See [OpenUI conformance](#openui-conformance).
- `$variables` live in the viewer's memory. Leaving the doc or quitting starts them over.
- `render_ui` does not stream. Streaming is `pairtty show --stream` only.
- `Flow` uses a simple layered layout. Up to about 8 nodes it reads well.
- `Image` draws PNG files only, and needs a terminal with kitty graphics (kitty, Ghostty, WezTerm, or herdr with `kitty_graphics = true`). Other terminals see a labelled box.
- A comment on a `Text` inside a `Card` or a `Row` opens under the whole `Card` or `Row`.
- The light palette needs a terminal that answers OSC 11, or `theme` set in the config.
- The viewer starts in about 81 ms and holds about 121 MB, the price of React and Yoga.

[docs/internals.md](docs/internals.md) has every limit, the measurements and how the pieces fit.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) has the setup, the scripts, how to add a component and the ADR rule: every pull request that changes code adds one in [docs/adr](docs/adr/README.md). [SECURITY.md](SECURITY.md) says how to report a vulnerability.

## License

pairtty is under the [MIT license](LICENSE). The binary also contains the Bun runtime and the npm packages pairtty is built with. Their licenses are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md), and `pairtty licenses` prints them.
