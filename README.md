<picture><source media="(prefers-color-scheme: dark)" srcset="site/src/logo-dark.svg"><img src="site/src/logo-light.svg" alt="pairtty" width="216" height="42"></picture>

pairtty is a screen you and your coding agent share in the terminal. The agent draws diagrams, tables, charts, diffs and questions in a pane next to it. You click an answer, comment on a block or ask something back, and the agent gets it right away.

![On the left, a person asks their coding agent to draw a request path and a table and to ask which option to wire up. On the right, pairtty view shows the diagram, the table and the question with Postgres picked.](docs/screenshots/pair.svg)

You type on the left, in your agent. The agent draws on the right, in `pairtty view`, and reads back what you click there.

Docs: [shinyaigeek.github.io/pairtty](https://shinyaigeek.github.io/pairtty/).

### Try it

No agent needed. Use two panes:

```sh
npm install -g pairtty
pairtty view                   # pane 1: the viewer
echo 'root = Choice("Ship it?", ["Yes", "Wait"])' | pairtty show   # pane 2: draw a question
pairtty feedback --wait        # pane 2: prints your answer as JSON
```

Click `Yes` and `[Send]` in the viewer, and `feedback` prints the answer. An agent does the same: it writes a program, pairtty draws it, and the agent reads what you clicked.

## Install

One binary for Linux and macOS, x64 and arm64. Pick one:

```sh
npm install -g pairtty
brew install Shinyaigeek/tap/pairtty
curl -fsSL https://raw.githubusercontent.com/Shinyaigeek/pairtty/main/install.sh | sh
```

`install.sh` downloads the binary from the [latest release](https://github.com/Shinyaigeek/pairtty/releases/latest) into `~/.local/bin` and checks its `.sha256`. To build from source, run `bun install && bun run build`, which writes `dist/pairtty`.

## Agents

In Claude Code, install the plugin. It brings the skill and the MCP server:

```
/plugin install pairtty --marketplace Shinyaigeek/pairtty
```

Other agents that read Agent Skills (Codex, Gemini CLI, opencode, pi) take [`skills/pairtty/SKILL.md`](skills/pairtty/SKILL.md) in their skills directory. An agent that takes only MCP servers can run `pairtty mcp`.

## Use

| Command                     | What it does                                                 |
| --------------------------- | ------------------------------------------------------------ |
| `pairtty view`              | The viewer. Run it in the pane where you want to see things. |
| `pairtty show [file]`       | Check and draw a program, from a file or stdin.              |
| `pairtty show --replace ID` | Redraw a doc in place.                                       |
| `pairtty show --stream`     | Draw a program as it arrives on stdin.                       |
| `pairtty feedback --wait`   | Print what you answered, commented or asked, as JSON lines.  |
| `pairtty guide`             | Every component with its arguments and an example.           |

`pairtty` alone lists every command. Each agent draws in its own session, so two agents never mix their docs or their feedback.

### Viewer: mouse and keys

The mouse does everything: click a block to focus it, click `💬` to comment, click an option and `[Send]` to answer, drag to copy text. The keys:

| Key                   | Action                          |
| --------------------- | ------------------------------- |
| `j` / `k`, PgDn, PgUp | Scroll                          |
| `g` / `G`             | Top / bottom                    |
| `[` / `]`, `h`        | Previous / next doc, history    |
| `/`, `n` / `N`        | Search, next / previous match   |
| Tab / Shift-Tab       | Focus the next / previous block |
| `c`, `a`, `y`         | Comment, ask the agent, copy    |
| arrows, space, Enter  | On a `Choice`: move, pick, send |
| `s`, `q`              | Switch session, quit            |

## OpenUI Lang

The agent writes [OpenUI Lang](https://openui.com), thesys' language for generative UI. pairtty draws it with thesys' own `@openuidev/react-lang` and runs its actions with `@openuidev/lang-core`. There is no pairtty DSL.

```
title = "Pick a database"
root = Stack([context, pick_db])
context = Text("Session store: ~2k writes/s, 24h TTL.")
pick_db = Choice("Which one should I wire up?", ["Redis", "Postgres"])
```

One statement per line, `root` is the entry point, and arguments are positional. A statement's name comes back in feedback, so the agent knows what you answered or commented on.

Components, grouped as in `examples/`:

- Layout: `Stack`, `Row` (columns that stack when narrow), `Card`, `Heading`, `Text`, `Separator`, `Callout` (info, warn, error, success), `Markdown` (headings, paragraphs, bullet and numbered lists, fenced code, blockquotes, rules and pipe tables from one Markdown string).
- Structured: `Table`, `List`, `KV`, `Steps` (done, doing, todo, failed), `Tree`, `Compare`.
- Diagram: `Flow`, a layered box-and-arrow diagram, top-down or left-to-right, with edge labels.
- Charts: `BarChart`, `Sparkline`, `LineChart` (braille), `Progress`.
- Code: `Code` with light highlighting, `Diff` for unified diffs.
- Media: `Image` for PNG files.
- Interactive: `Choice`, single or multi, with an optional free-text other, and `Input`, a free-text answer. Either can bind a `$variable` and run an action. Any statement can take a comment.

`pairtty guide` lists every argument of each one. A program with an error is refused with its line, so the agent fixes it before you see it.

A `Choice` or an `Input` can bind a `$variable` and run an OpenUI `Action`, so a doc can change without a round trip to the agent:

```
$tab = "plan"
root = Stack([tab, body])
tab = Choice("Show:", ["plan", "risks"], null, null, $tab, Action([]))
body = $tab == "risks" ? risks : plan
plan = Steps([["Build", "done"], ["Migrate", "doing"]])
risks = List(["Locks the users table for a minute"])
```

Only an `@ToAssistant("message")` step reaches the agent.

## Feedback

`pairtty feedback` and the MCP `await_feedback` tool deliver each answer, comment and question once:

```json
{
  "docId": "0mw21ani8-0hxa7",
  "statementId": "pick_db",
  "kind": "choice",
  "value": ["Postgres"],
  "statement": "pick_db = Choice(...)",
  "title": "Pick a database",
  "at": "2026-11-04T11:29:16.216Z"
}
```

`kind` is `choice`, `input`, `comment` or `ask`.

## Config

Optional, at `~/.config/pairtty/config.toml`. `pairtty config` checks it.

```toml
[components]
exclude = ["Image"] # turn built-ins off

[viewer]
open = "pane" # open the viewer next to the agent, in herdr, tmux, zellij, WezTerm or kitty
theme = "auto" # or "dark", "light"

[store]
prune = "7d" # how long an idle session is kept
```

Without `open`, pairtty never opens a pane on its own: you run `pairtty view`.

## OpenUI conformance

`pairtty view` is not a conforming OpenUI client: it has its own components and calls no tools. What passes the spec's fixtures is the parser pairtty ships, thesys' `@openuidev/lang-core`, and for level 2 a test host, not the viewer. `bun run conformance` runs them.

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

## Limits

- No tools: a `Query` keeps its defaults and `@Run` stops the plan. `@OpenUrl` is copied, not opened.
- `$variables` live in the viewer's memory and start over when you leave the doc.
- `render_ui` does not stream. `pairtty show --stream` does.
- `Flow` reads well up to about 8 nodes.
- `Image` draws PNG only, in terminals with kitty graphics.
- The viewer starts in about 81 ms and holds about 121 MB.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The reasons behind the design are in [docs/adr](docs/adr/README.md).

## License

[MIT](LICENSE). Licenses of the bundled runtime and packages are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
