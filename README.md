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

By default pairtty never opens a pane, window or browser on its own. If no viewer is running, `pairtty show` stores the doc and says so. The viewer shows it when you start one. Inside herdr, tmux, zellij, WezTerm or kitty, the [config file](#config) can have pairtty open the viewer in a new pane instead.

### Built on OpenUI

The agent writes [OpenUI Lang](https://openui.com), the language thesys' OpenUI defines for generative UI. pairtty validates it, and `pairtty view`, running in a pane you opened, draws it with thesys' own `@openuidev/react-lang` `Renderer`. Every component is a react-lang `defineComponent` whose renderer is an [Ink](https://github.com/vadimdemedes/ink) (React for the terminal) component, so a new component is one React component. There is no pairtty DSL.

The price of React and Yoga is startup and memory: the compiled viewer paints its first frame about 81 ms after it starts and holds about 121 MB. See [Numbers](#numbers).

## Install

pairtty is one binary, about 112 MB because the Bun runtime is inside it, built for Linux and macOS on x64 and arm64. The Linux binary needs glibc 2.17 or newer. There is no build for musl, so on Alpine you build from source. Every path below puts the same binary from the latest [GitHub Release](https://github.com/Shinyaigeek/pairtty/releases) on your `PATH`; pick the one you trust.

Installing has two steps. First the binary, then the plugin or the skill that tells your agent to use it: see [Agents](#agents).

### npm

```sh
npm install -g pairtty
```

Needs Node 18 or newer, at install time only. The `pairtty` package depends on one package per OS and CPU (`pairtty-linux-x64` and its three siblings), each limited by npm's `os` and `cpu` fields so npm fetches yours, and its `pairtty` command runs that binary. `npm install -g pairtty@latest` updates it. pnpm, bun and yarn install it the same way.

### Homebrew

```sh
brew install Shinyaigeek/tap/pairtty
```

The formula in [Shinyaigeek/homebrew-tap](https://github.com/Shinyaigeek/homebrew-tap) downloads the release binary for your OS and CPU and checks it against the release's `.sha256` file. `brew upgrade pairtty` updates it.

### From the GitHub Release

Download `pairtty-<os>-<arch>` and its `.sha256` from the [latest release](https://github.com/Shinyaigeek/pairtty/releases/latest), then check and install it yourself:

```sh
sha256sum -c pairtty-linux-x64.sha256         # shasum -a 256 -c on macOS
install -m 755 pairtty-linux-x64 ~/.local/bin/pairtty
```

The npm tarballs are attached to the release too, for `npm install -g ./pairtty-linux-x64-0.1.0.tgz ./pairtty-0.1.0.tgz` without the registry.

### install.sh

```sh
curl -fsSL https://raw.githubusercontent.com/Shinyaigeek/pairtty/main/install.sh | sh
```

The script does the previous section for you: it downloads the binary for your OS and CPU from the latest release into `~/.local/bin` and checks it against the `.sha256` file. It is about 50 lines; read it first. `PAIRTTY_VERSION=v0.1.0` pins a release, and `PAIRTTY_INSTALL_DIR` changes the directory.

### Updating

`pairtty update` replaces a binary that `install.sh` or you put in place with the latest release, or with the release `--version v0.2.0` names, and prints `old -> new`, followed by `(downgrade)` when the named release is older. It downloads the same asset as `install.sh` and checks the same checksum. The checksum catches a corrupt or truncated download, not a tampered release. Then it writes the new binary next to the old one and renames it over the old one, so an interrupted update leaves the old binary in place. On the latest release it says so and exits 0, and it also says when the installed plugin is newer than any release. A binary that npm or Homebrew installed, one built from source, or one in a directory you cannot write, it does not replace: it prints the command that does (`npm install -g pairtty@latest`, `brew upgrade pairtty`, or `git pull` and `bun run build`) and exits 1.

`PAIRTTY_BASE_URL` (for `install.sh`) and `PAIRTTY_RELEASE_URL` (for `pairtty update`) replace the GitHub release source, for a mirror or a test server.

### From source

Requires Bun 1.4.5 or newer.

```sh
bun install
bun run build                  # writes dist/pairtty
ln -s "$PWD/dist/pairtty" ~/.local/bin/pairtty
```

`bun packages/cli/src/cli.command.ts <command>` also works without building. It runs React's development build and transpiles on start, so it is about twice as slow.

## Agents

An agent uses pairtty when it has the pairtty skill, which tells it when to draw and how. In Claude Code, install the plugin. It brings the skill and the MCP server:

```
/plugin install pairtty --marketplace Shinyaigeek/pairtty
```

Before Claude Code 2.1.275, add the marketplace first: `/plugin marketplace add Shinyaigeek/pairtty`, then `/plugin install pairtty@pairtty`.

The plugin runs `pairtty mcp` from your `PATH`, so install the binary first. The server exposes `render_ui` (returns errors as `line N: message`, or the doc id and the statement ids, and takes `replace` to redraw a doc drawn earlier), `get_ui_guide`, `await_feedback` and `clear_ui`. The skill tells the agent to use pairtty only when you ask to see something, and to say a pane opened only when `render_ui` or `pairtty show` reports that pairtty opened one. If the binary is missing, the skill tells the agent to give you the install command instead of drawing.

Claude Code updates the plugin, but not the binary. The plugin's MCP config passes its own directory to the server as `PAIRTTY_PLUGIN_ROOT`, and the server reads the plugin's version from there. When the binary is older, `get_ui_guide` and `render_ui` results carry one line that tells the agent to ask you whether to run `pairtty update`, run it only when you say yes, and tell you what it printed. The line comes first, except on an error result, where it follows the errors. A server started without the plugin never adds the line. The server keeps running the old binary until `/mcp` reconnects it or a new session starts.

Other agents that read Agent Skills (Codex, Gemini CLI, opencode, pi) use the same skill through the CLI. Put [`skills/pairtty/SKILL.md`](skills/pairtty/SKILL.md) in the agent's skills directory, for example `~/.agents/skills/pairtty`:

```sh
mkdir -p ~/.agents/skills/pairtty
curl -fsSL https://raw.githubusercontent.com/Shinyaigeek/pairtty/main/skills/pairtty/SKILL.md -o ~/.agents/skills/pairtty/SKILL.md
```

In a checkout of this repository, link `skills/pairtty` there instead, and `git pull` updates it. An agent that takes MCP servers and not skills can run `pairtty mcp` as a stdio server.

## Use

```sh
pairtty view                     # in the pane where you want to see things
pairtty show examples/diagram.oui
echo 'root = Callout("Deploy finished", "success")' | pairtty show
cat examples/diagram.oui | pairtty show --stream   # drawn chunk by chunk as it arrives on stdin
pairtty feedback --wait          # block until you answer, comment or ask in the viewer
```

| Command                                            | What it does                                                                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `pairtty show [file\|-] [--title T]`               | Validate and store a doc. Errors go to stderr as `file:line: message` and exit 1.                                                  |
| `pairtty show --replace ID [file\|-]`              | Redraw doc `ID` in place with a new program. It keeps its id and its place in history.                                             |
| `pairtty show --stream [--title T] [--replace ID]` | Draw a program as it arrives on stdin, chunk by chunk, and validate it when stdin ends. See [below](#streaming).                   |
| `pairtty view`                                     | The viewer. Shows the newest doc and follows new ones.                                                                             |
| `pairtty feedback [--wait] [--timeout S] [--peek]` | Print unconsumed feedback as JSON lines. `--wait` blocks until one arrives (exit 2 on timeout).                                    |
| `pairtty guide`                                    | The OpenUI Lang guide, generated from the component library.                                                                       |
| `pairtty clear`                                    | Delete this session's docs and feedback.                                                                                           |
| `pairtty prune [--older-than 7d] [--dry-run]`      | Remove sessions and docs idle for longer than that (`30m`, `12h`, `7d`). See below.                                                |
| `pairtty mcp`                                      | Stdio MCP server for agents.                                                                                                       |
| `pairtty config`                                   | Check the [config file](#config). Prints its path and what it turns on, or its errors (exit 1).                                    |
| `pairtty update [--version vX.Y.Z]`                | Replace this binary with the latest release, or the one named, or say which package manager command does. See [Install](#install). |
| `pairtty licenses`                                 | Print the licenses of pairtty, Bun and the npm packages in the binary. See [License](#license).                                    |
| `pairtty --version`                                | Print the version, and the Claude Code plugin's version when it finds the plugin.                                                  |

`show` prints one line, and its second word is the doc's id. A new doc prints `shown <docId> in the open viewer`, or `stored <docId> and ...` when no viewer shows the session. `pairtty show --replace <docId>` validates a program the same way and overwrites that doc. The id and its place in history stay, the source and the title are the new ones, and an id that is missing, empty or longer than 64 characters is an error. With a viewer open, a replace of the session's newest doc prints `replaced <docId> in the open viewer (redrawn now if the user is on it, or when they go back to it)`, because the user may be reading an older doc. A replace of an older doc prints `replaced <docId> in the open viewer as an older doc (redrawn now if the user is on it, or when they go back to it)`. A viewer that shows the doc redraws it in place. It keeps the scroll position, keeps the focused statement while a statement with that id exists, and keeps an answer already sent while its statement is unchanged. A replaced doc elsewhere in the history is not a newer doc. An agent that reports progress therefore replaces its one doc instead of adding ten, and feedback on it keeps the same `docId`.

Each agent draws in its own session, so two agents never overwrite each other's docs or read each other's feedback. The session is named after the agent's terminal pane (the first set of `HERDR_PANE_ID`, `TMUX_PANE`, `ZELLIJ_PANE_ID`, `WEZTERM_PANE` and `KITTY_WINDOW_ID`), which the CLI and the MCP server both inherit. Outside a pane it is named after the Claude Code process both run under (`claude-<pid>`), so agents in any terminal stay apart. Outside both it is `default`. `--session NAME` or `PAIRTTY_SESSION` overrides it.

A viewer shows one session at a time, and several viewers can run, for example one per agent. `pairtty view` opens on the session that drew most recently, or on `--session NAME`, and stays there. When another session draws, the header's `[⇄ …]` button shows `● N`, unless another viewer already shows that session; press `s` or click it to switch. Answers and comments go back to the session on screen.

State lives in `~/.pairtty/<session>/` (`PAIRTTY_HOME` moves it): `docs/<docId>.json`, `feedback.jsonl`, the consumed-feedback `cursor`, and `meta.json` (the agent's directory, for the label). `~/.pairtty/viewers/<pid>-<token>.json` records which session each running viewer shows. There is no daemon; the filesystem is the bus.

A session's last activity is the newest mtime of its docs, `feedback.jsonl` and `meta.json`. `pairtty prune` removes each session idle for longer than `--older-than` (the config's `[store] prune`, else 7 days), and in the sessions it keeps, removes the docs older than that which no unconsumed feedback refers to. It never touches a session a running viewer shows, and it keeps a `claude-<pid>` session whose process still runs and the current session while it has unconsumed feedback. It looks only in a directory whose `meta.json` pairtty wrote, does not follow a symbolic link, and removes only the files pairtty writes there. `--dry-run` prints what it would remove and changes nothing. Once a day, `pairtty show` and `render_ui` run the same prune in a detached process after they store the doc, so the agent never waits for it; `~/.pairtty/last-prune` records when, and on other days the check is one `stat`. `PAIRTTY_PRUNE=0` or `prune = false` turns the daily prune off.

### Streaming

`pairtty show --stream` draws a program while it is still being written, for example the output of a model piped in. It is in 0.2.0 and later. To watch it with a file, feed the file a line at a time:

```sh
while IFS= read -r line; do printf '%s\n' "$line"; sleep 0.1; done < examples/structured.oui | pairtty show --stream
```

The first chunk creates a doc and each later one replaces it under the same id, so the viewer redraws it in place and the header shows `▸ streaming`. Every frame is a valid page of what has arrived. A statement that refers to one not yet written is drawn without it, with no placeholder, and a statement that does not parse yet is not drawn. An unknown component or a component that throws costs only its own block, and the viewer names it under the doc, in a block that starts `⚠ 1 problem in what has arrived`. When stdin ends, the whole text goes through the same validation as `show`. A valid program prints the line `show` prints and exits 0. An invalid one prints the same `<stdin>:line: message` errors and exits 1, and its doc stays, since the viewer has already drawn it; the viewer then draws it as any stored doc that fails. Ctrl-C ends the stream the same way, except that the command then says the stream was cut and exits 130 (129 for SIGHUP, 143 for SIGTERM), so a caller can tell a cut doc from a finished one. With `--replace`, a stream that ends invalid puts the old doc back. `--stream` reads only stdin, and naming a file with it is an error.

While a doc streams, a reader who sees its last row follows it: each chunk leaves the newest row at the bottom of the pane. Scrolling up stops that, and the statement at the top of the pane then stays where it is while chunks arrive above or below it. `G` goes back to the end and follows again. The viewer writes only the rows of the pane that changed.

### Viewer: mouse and keys

The viewer works with the mouse alone, and every action also has a key. It turns on SGR mouse reporting (any-motion, for hover) and bracketed paste, and turns both off on `q`, on a signal and after a crash. herdr and tmux forward the reports to the pane. While mouse reporting is on, the terminal's own text selection usually needs Shift (or Option in some Mac terminals) held, so the viewer selects text itself: drag over it and the release copies it. A copy goes to the terminal as OSC 52 and also to a local clipboard tool when one is installed (`wl-copy` under Wayland, `xclip`, `xsel` or `pbcopy`). tmux passes OSC 52 on only with `set -g set-clipboard on`; without it the local tool does the job. `PAIRTTY_CLIPBOARD` names another clipboard command, and `PAIRTTY_CLIPBOARD=0` turns the local tool off. `PAIRTTY_MOUSE=0` leaves the mouse to the terminal.

The viewer has a dark and a light palette. With `auto`, the default, it asks the terminal for its background colour at startup (OSC 11) and picks the palette that reads on it, and falls back to dark when the terminal does not answer. `PAIRTTY_THEME` (`auto`, `dark` or `light`) and `theme` in the [config file](#config) set it, and the variable wins. Any other value of `PAIRTTY_THEME` stops the viewer with an error.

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

Comment, ask and Input boxes are one text field. It wraps at the pane width, counts wide characters as two cells, and puts the terminal's own caret where you type, so an IME composes in place. Enter sends, Esc cancels, and Ctrl-J (or Alt-Enter) breaks a line where the field allows it. A paste arrives in one piece. Left / Right, Home / End (also Ctrl-A / Ctrl-E), Up / Down between wrapped rows, Backspace, Delete, Ctrl-W, Ctrl-U and Ctrl-K edit, and a click in the text moves the caret. Clicking elsewhere leaves a box open with its text, and Tab moves on from it.

`h` lists this session's docs, newest first, with each doc's title or first text, its time, and a mark on the one on screen. While the list is open, `[`, `]` and `s` close it and act, as a click on their buttons does, `q` quits, and the other keys wait until it closes. `/` searches the text as it is drawn, not the source, so what you see is what matches. The search ignores case. The viewer paints every match in reverse video and the current one in bold as well, scrolls to the first one, and counts them in the footer.

While you look at an older doc, new docs do not pull you away. The footer says how many are newer and `]` gets there. The same holds while a box has text in it, while you type a search, and while the history list is open, so a new doc never throws away what you were typing or picking. Text you leave in a box stays with its doc: go to another doc or session and back, and it is there. It lives in the viewer's memory, so quitting drops it. When the footer runs out of room in a narrow pane, it drops the key help first, then shortens the note to `1 newer ]`, then drops the search query and keeps the match count, then shortens the buttons to `[<]` `[>]` `[Hist]`, and leaves out whole any button that still does not fit. It never cuts a button mid-word.

## OpenUI Lang

A program is one statement per line. `root` is the entry point. Statement names are what the user focuses, comments on and answers, so they come back in feedback as `statementId`.

```
title = "Pick a database"
root = Stack([context, pick_db])
context = Text("Session store: ~2k writes/s, 24h TTL.")
pick_db = Choice("Which one should I wire up?", ["Redis", "Postgres"])
```

An argument may be an expression: operators, `cond ? a : b`, `name.field`, `{key: value}` objects, `$state` variables and `@` built-ins such as `@Count` and `@Each`. pairtty evaluates it when it draws, and `show` checks the argument as the value it has when the doc is first drawn. A `$state` variable changes only when the user sends a `Choice` or an `Input` that binds it or runs an action, as the second example below shows. pairtty calls no tool, so a `Query` keeps its defaults, and `show` says so in a warning for each `Query` and `Mutation`.

```
$done = 3
root = Stack([summary, bar])
tasks = [{name: "parser"}, {name: "viewer"}, {name: "docs"}, {name: "release"}]
summary = Text($done + " of " + @Count(tasks) + " done")
bar = Progress([["tasks", $done, @Count(tasks)]])
```

`Choice` and `Input` take two more optional arguments, last: `value`, a `$variable` that takes the answer when the user sends it, and `action`, an OpenUI `Action([...])` plan that runs then. thesys' own runtime, `@openuidev/lang-core/runtime`, runs the plan; pairtty does not interpret it. `@Set` and `@Reset` change state, and the viewer draws the doc again with the new values. `@ToAssistant("message", context)` sends the answer to the agent, with `message`, `context` and `state` added to its [feedback](#feedback). A plan without one sends the agent nothing, so `Action([])` keeps the answer in the viewer, as in these tabs. A `Choice` whose plan has no `@ToAssistant` step, and which has no other option, runs the plan as soon as an option is picked and draws no `[Send]`. Without `action`, the answer reaches the agent as it always did.

```
$tab = "plan"
root = Stack([tab, body])
tab = Choice("Show:", ["plan", "risks"], null, null, $tab, Action([]))
body = $tab == "risks" ? risks : plan
plan = Steps([["Build", "done"], ["Migrate", "doing"]])
risks = List(["Locks the users table for a minute"])
```

A bound `Choice` starts on the option its variable holds, and `show` refuses a binding to a variable with no starting value. `@OpenUrl` opens nothing: the viewer copies the link and shows it in the footer. `@Run` needs a tool, so a plan stops at the `@Run` of a `Mutation`, and the `@Run` of a `Query` fetches nothing and the plan goes on. The footer says which. The variables live in the viewer's memory with their doc. A replace keeps each variable whose declaration did not change, and leaving the doc or quitting drops them ([ADR 0063](docs/adr/0063-choice-and-input-answer-through-openui-actions-run-by-lang-core.md)).

Arguments are positional only, `null` skips an optional one, and a `"..."` string may span lines. OpenUI Lang has no named arguments and no `"""` strings; pairtty rejects both with a message that says so, because lang-core would otherwise misparse them quietly. lang-core reads a one-line string by JSON rules and keeps a string that spans lines as written. In a one-line string, escapes follow JSON, so write `\\*` for a literal star and `\n` for a line break. In a string that spans lines, nothing is unescaped, so write `\*` and real line breaks. A one-line string with a single `\*` is not valid JSON, so lang-core keeps it as written too, and its `\n` then draws as two characters.

lang-core is lenient. It drops an element it cannot validate and keeps going, and it does not check enums or tuples nested inside lists. `pairtty show` and `render_ui` therefore treat every lang-core error as fatal, then run each element's props through its zod schema, then the component's own check (an Image file exists, a Flow edge names a declared node). lang-core reports no positions, so pairtty rescans the source to put each error on its statement's line, and adds a did-you-mean for unknown components and undefined names:

```
<stdin>:2: unknown component `Txet` (did you mean Text?); run `pairtty guide` for the list
<stdin>:1: `intro` is not defined (did you mean intor?)
<stdin>:3: Steps argument `steps[0][1]`: Invalid option: expected one of "done"|"doing"|"todo"|"failed"
<stdin>:2: OpenUI Lang has no named arguments (`key: value`); pass arguments by position and use null to skip an optional one
```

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

`pairtty guide` lists every argument with its type, description and an example, generated from the zod schemas. react-lang's own `library.prompt()` was not used: it drops the per-argument descriptions, prints tuples as `any[]`, and spends most of its length on forms and tool calls, which a terminal viewer does not have, and on streaming, which an agent that sends a whole program does not need.

`Markdown` draws a Markdown string with the renderers of `Heading`, `Text`, `List`, `Code`, `Table` and `Separator`, so the output matches the equivalent statements. It knows ATX and setext headings (levels 4 to 6 draw like level 3), paragraphs, bullet and numbered lists with nesting and start numbers, fenced code with a language, blockquotes, horizontal rules, pipe tables with `\|` in a cell, and inline bold, code, em and links, which draw as `text (url)`. A backslash before `*`, `_`, `` ` `` or a backslash writes the character itself, in `Markdown` and in every other text argument, and `Markdown` takes the same escape before any other ASCII punctuation, such as `\#` or `1\.`. Soft line breaks join, so prose wrapped in the source rewraps at the pane width, and a line that ends in a backslash or two spaces breaks. A fenced code block inside a list item is drawn after the list, at the left margin, and the next item continues the numbering. A Markdown statement is one statement: the user focuses and comments on the whole block, as with `Text`, not on a heading or a row inside it. Content the user may want to discuss per row still goes in `Table`, `List` or `Choice` statements.

## OpenUI conformance

`pairtty view` is not a conforming OpenUI client, and this section says where it falls short. It draws OpenUI Lang with its own component library. Its two interactive components, `Choice` and `Input`, answer through OpenUI actions: on Send, the viewer hands the answer to thesys' runtime, `@openuidev/lang-core/runtime`, which sets the bound `$variable` and runs the statement's `Action` plan. `@Set`, `@Reset`, `@ToAssistant` and `$variable` bindings work, and each `@ToAssistant`, or the answer itself when there is no plan, reaches the agent through the [feedback](#feedback) log. The viewer has no tools, so a `Query` keeps its defaults, a `Mutation` never runs and `@Run` stops the plan. `@OpenUrl` is shown and copied, not opened. No other component takes input, and the viewer has no forms. What passes the fixtures below is the parser pairtty ships, lang-core, and for level 2 a test host in `packages/conformance`.

The OpenUI spec says a client claims conformance by passing the fixtures for its version ([language.md, Appendix B](https://github.com/thesysdev/openui/blob/41b22dd83c86d4745ef11a7e20262d50be08acba/spec/language.md#appendix-b-conformance-fixtures)). `bun run conformance` fetches those fixtures from `thesysdev/openui` at one pinned commit, runs them, and prints this table. CI runs it on every pull request and fails when a case fails or when the table below is stale.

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

Level 1 reads each program and compares the canonical JSON the fixtures' README describes: the tree, the errors, unresolved names, orphans, `incomplete`, state, and for streamed cases the chunked result against a batch parse. pairtty has no parser or evaluator of its own. The parsing, evaluation, streaming and edit merge in this column are thesys' `@openuidev/lang-core`, the version in `packages/ui/package.json` (a test fails if the suite runs another), and `packages/conformance/test/program.test.ts` is a port of upstream's runner. The column shows that the lang-core pairtty ships passes the suite. pairtty's own work is what happens after the tree exists: drawing it in terminal cells, and input.

Level 2 replays the clicks and typing in each case's `interactions.json` and compares the events the host receives, the state and the tool calls, by the rules of upstream's runner. The fixtures use their own library of 12 components. `packages/conformance` draws those as Ink components that exist only for this check, and they are not in the binary. It mounts each program once with Ink's `render()` into an 80 by 24 screen buffer, and stops a program that draws past it, and every interaction goes in as the bytes a terminal sends, through the same input parser `pairtty view` uses. Each case runs twice. One run clicks with an SGR mouse press and release on a cell of the button or the input. The other uses keys alone: `Tab` to the statement, then `Enter`. Typed text arrives as key bytes and is committed by `Enter`. A case counts only when both runs pass. The column measures that live host and the test components. It does not measure the viewer's own loop, which redraws each frame from nothing, runs an action in a runtime it builds for that one Send, and runs no query or mutation ([ADR 0059](docs/adr/0059-level-2-of-the-fixtures-runs-in-a-live-ink-mount-and-takes-its-input-as-terminal-bytes.md), [ADR 0063](docs/adr/0063-choice-and-input-answer-through-openui-actions-run-by-lang-core.md)). The viewer's actions are tested in `packages/ui/test/action.test.ts` and `packages/viewer/test/action.test.ts` with pairtty's own `Choice` and `Input`, not with the fixtures, whose library pairtty does not draw.

### Client checklist

Section 10 of the spec lists what a conforming client does. This table says, for each item, what does it in pairtty and what shows it. "lang-core" means thesys' `@openuidev/lang-core`, not code in this repository.

| Section 10 of the spec                                                                       | In pairtty                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Shown by                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MUST parse the complete grammar of section 1                                                 | lang-core parses every program, and `pairtty show` and `render_ui` take what it parses: operators, `$state` reads, ternaries, `@` built-ins, member access and objects. They evaluate each argument and check the value against the component's schema. Before lang-core reads a program they refuse three things it would misread without an error: a `key: value` argument directly inside a component call, a `"""` string, and a bracket or string left open. No complete fixture program is refused for those. | Level 1, `grammar` 7 / 7, for lang-core; `packages/conformance/test/gate.test.ts` for the three refusals; `packages/ui/test/lang.test.ts` for the expressions                                                                                                                                 |
| MUST follow section 2.2 (entry)                                                              | lang-core picks the entry. `show` requires a `root = ...` statement and refuses a program that would get its entry by the spec's fallback.                                                                                                                                                                                                                                                                                                                                                                          | Level 1, `entry` 7 / 7, for lang-core only                                                                                                                                                                                                                                                    |
| MUST follow section 4 (streaming)                                                            | `pairtty show --stream` draws a frame after each write: an unresolved reference is left out with no placeholder, and a statement that does not parse yet is not drawn. Each frame is a new parse of the whole text so far, by lang-core, not a chunk pushed into a parser that keeps its completed statements, which is what the fixtures run. Chunks closer than 50 ms share a frame. The viewer runs no query or mutation at all, so none runs while streaming.                                                   | Level 1, `streaming` 4 / 4, for lang-core's chunk parser; `packages/ui/test/stream.test.ts` draws the spec's worked example with pairtty's components in place of its own, and cuts an example at every seventh character; `packages/e2e/test/stream.test.ts` pipes chunks into a real viewer |
| MUST follow section 7 (edit merge)                                                           | lang-core's `mergeStatements` passes the fixtures. pairtty has no entry that takes a patch: `--replace` and `render_ui`'s `replace` take a whole program.                                                                                                                                                                                                                                                                                                                                                           | Level 1, `editing` 5 / 5, for lang-core only                                                                                                                                                                                                                                                  |
| MUST follow section 8 (recovery and error reporting)                                         | While a stream is open, pairtty drops what fails and draws the rest, as section 8.1 says. For a finished program it is stricter than the spec on purpose: `show` and `render_ui` refuse a program with any error and report each one with its line, so the agent fixes it instead of the user reading a page with a part missing.                                                                                                                                                                                   | Level 1, `errors` 12 / 12, for lang-core; `packages/ui/test/lang.test.ts` for the refusals                                                                                                                                                                                                    |
| MUST NOT let generated content crash the host, including renderers that throw                | A finished doc that fails to draw becomes one error block and the viewer keeps running. While a stream is open a component that throws costs its own block.                                                                                                                                                                                                                                                                                                                                                         | `packages/ui/test/stream.test.ts`, `packages/viewer/test/stream.test.ts`, and the viewer test for a doc that cannot be drawn                                                                                                                                                                  |
| MUST resolve tools case-sensitively and keep user-entered state across parses and edits      | The viewer calls no tools. In the level 2 host react-lang resolves them, and no fixture has tool names that differ only in case, so nothing here shows that half. In the viewer, an answer picked in a `Choice` or typed in an `Input` stays when the doc is replaced, as long as that statement is drawn the same, and a `$variable` an action set stays as long as the new doc declares it as the old one did.                                                                                                    | `packages/viewer/test/state.test.ts`, for the answers; `packages/viewer/test/action.test.ts`, for the variables                                                                                                                                                                               |
| SHOULD give hosts a hook for unknown components, to show a diagnostic instead of blank space | While a stream is open the viewer names the unknown component in a block under the doc. `show` refuses a finished program that has one, with a did-you-mean.                                                                                                                                                                                                                                                                                                                                                        | `packages/viewer/test/stream.test.ts`; `packages/ui/test/lang.test.ts`                                                                                                                                                                                                                        |
| MAY pace the visual reveal of streamed content                                               | Not paced. `show --stream` stores at most one doc every 50 ms and the viewer draws each one it sees.                                                                                                                                                                                                                                                                                                                                                                                                                | `bun run bench:stream`                                                                                                                                                                                                                                                                        |

`OPENUI_FIXTURES=<dir> bun run conformance` runs another copy of the fixtures, as it does for upstream's runners. The commit is `COMMIT` in `packages/conformance/src/fixtures.repository.ts`.

## Adding a component

Write one react-lang `defineComponent` whose renderer is an Ink component, wrap it with `pairtty()` for the guide group and an example, and add it to `COMPONENTS` in `packages/ui/src/registry.view.tsx`. This is `Progress`:

```tsx
// packages/ui/src/components/progress.view.tsx
export const Progress = pairtty(
  defineComponent({
    name: "Progress",
    description: "Labelled progress bars, one per row, e.g. migration or rollout progress.",
    props: z.object({
      items: z
        .array(z.tuple([z.string(), z.number(), z.number().optional()]))
        .min(1)
        .describe("rows as [label, done, total?]; total defaults to 100"),
    }),
    component: function Progress({ props }) {
      const width = useWidth();
      const labelW = Math.min(Math.max(...props.items.map(([l]) => stringWidth(l))), Math.floor(width / 3));
      const barW = Math.max(1, width - labelW - 7);
      return (
        <Box flexDirection="column">
          {props.items.map(([label, done, total = 100], i) => {
            const frac = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
            const filled = Math.round(frac * barW);
            return (
              <Box key={i} gap={1}>
                <Box width={labelW} flexShrink={0}>
                  <Text color={color("muted")}>{truncate(label, labelW)}</Text>
                </Box>
                <Text>
                  <Text color={color(frac === 1 ? "green" : "accent")}>{"█".repeat(filled)}</Text>
                  <Text color={color("border")}>{"░".repeat(barW - filled)}</Text>
                </Text>
                <Text bold>{`${Math.round(frac * 100)}%`.padStart(4)}</Text>
              </Box>
            );
          })}
        </Box>
      );
    },
  }),
  { group: "charts", example: `root = Progress([["tables migrated", 2, 5], ["rollout", 40], ["ｔｅｓｔｓ", 212, 212]])` },
);
```

The zod schema is the single source. lang-core validates positional arguments against it, pairtty re-checks nested values with it, and `pairtty guide` prints it. The positional order is the key order of `z.object`. The tests then hold the component to the rest of the contract: its example must validate, some file in `examples/` must use it, and every example must render within 40, 80 and 160 cells with wide characters counted as 2. `bun run golden` writes the new golden text.

What a component can use, all in `packages/ui/src/context.view.tsx` and `packages/ui/src/ink/`. A component is a view, so it imports only models and other views:

- `useWidth()` is the cell width the component draws into. Ink only knows widths after layout, so containers that split space (`Row`, `Card`, `KV`) set it for their children with `<WithWidth width={n}>`.
- `<Para text prefix indent>` wraps a paragraph with **bold**, `code` and _em_ markup (a backslash before a marker writes it literally), breaking wide text (CJK, fullwidth forms, emoji) between any two characters. Ink's own `<Text>` wrapping only breaks at spaces and keeps a leading space on wrapped lines.
- `<Lines lines>` draws pre-laid-out styled lines. Flow, the charts, Table, Tree, Code and Diff are pure text renderers (`packages/ui/src/text/`) wrapped this way, because a layered graph layout or a braille plot is not something Ink's flexbox helps with.
- `useRenderOpts()` gives the doc's `baseDir`, `files` (the only way a component reads a file: `files.exists(path)` and `files.pngSize(path)`), whether the terminal shows kitty images (and its cell size), and `local(statementId)`, the viewer's interactive state for that statement.
- An interactive component also passes `interactive: { init, key, click, hint }` in its `pairtty()` metadata. The viewer routes keys to the focused statement through `key`. For the mouse, the component wraps each clickable part in `<Hit id={statementId} action="...">` (`packages/ui/src/context.view.tsx`). Hit reports its cells from the layout, and a click there calls `click(props, state, action, typed)`. `Choice` is the example: its options are `option:<i>` and its button is `send`.
- A component that asks for free text passes `field: (props) => ({ placeholder, multiline })` instead. The viewer draws its text field under the statement and sends the answer as `input` feedback. The component reads `{ sent }` from `local` to show the answer. `Input` is the one example.
- An interactive component can also open a one-line field of its own. Its `interactive.field(props)` gives the placeholder, a step returns `field: { open: text }` or `field: "close"`, and `key` and `click` get the field's text while it is open. The field's Send and Enter arrive as the click `send`. `Choice`'s other option works this way.
- A `check(props, { baseDir, files })` in the metadata rejects what a schema cannot, at `show` time.

Every statement is wrapped in an anchor (`packages/ui/src/registry.view.tsx`) that reads its row range from Ink's Yoga layout. The viewer uses those boxes for Tab focus, clicks, hover, the focus gutter and comments, so a component author does nothing for them.

## Feedback

The viewer appends feedback to `~/.pairtty/<session>/feedback.jsonl`. `pairtty feedback` and the MCP `await_feedback` tool read from a cursor, so each item is delivered once.

```json
{"docId":"0mw21ani8-0hxa7","statementId":"pick_db","kind":"choice","value":["Postgres"],"statement":"pick_db = Choice(\"Which one should I wire up?\", [\"Redis\", \"Postgres\"])","title":"Pick a database","at":"2026-11-04T11:29:16.216Z"}
{"docId":"0mw21ani8-0hxa7","statementId":"ttl","kind":"input","text":"48h","statement":"ttl = Input(\"What TTL?\", \"e.g. 24h\")","title":"Pick a database","at":"..."}
{"docId":"0mw21ani8-0hxa7","statementId":"context","kind":"comment","text":"5k writes/s, not 2k","statement":"context = Text(\"Session store: ~2k writes/s, 24h TTL.\")","title":"Pick a database","at":"..."}
{"docId":"0mw21ani8-0hxa7","kind":"ask","text":"why not both?","title":"Pick a database","at":"..."}
```

`statement` is the statement's OpenUI Lang source as the doc holds it, every line of it. `title` is the doc's title, on every kind, when the doc has one. An agent whose context no longer holds the doc can still tell what "5k, not 2k" corrects. The viewer adds both when it writes the item, so `pairtty feedback` reads nothing else. Items written before these fields existed lack them.

The text typed into a Choice's other option arrives in `value` as one more string, after the listed options picked with it.

A `Choice` or `Input` with an `action` writes one item for each `@ToAssistant` step its plan runs, and none for a plan without one. The item is the usual `choice` or `input` item plus `message` and, when the step gave one, `context`, both as the step evaluated them, and `state`, the doc's `$` variables after the plan ran. A statement with a bound `value` and no `action` writes the usual item plus `state`. One with neither writes exactly what it did before.

```jsonl
{"docId":"0mxlcevr5-000000718m","statementId":"go","kind":"choice","value":["wait"],"message":"rollout answer","context":{"tab":"risks","switches":1},"state":{"$tab":"risks","$switches":1},"statement":"go = Choice(\"Roll out now?\", [\"yes\", \"wait\"], null, null, null, Action([@ToAssistant(\"rollout answer\", {tab: $tab, switches: $switches})]))","title":"Rollout","at":"..."}
```

## Config

pairtty reads `$PAIRTTY_CONFIG`, else `${XDG_CONFIG_HOME:-~/.config}/pairtty/config.toml`. Without the file, every built-in component is on and pairtty never opens a viewer. `show`, `guide` and every MCP tool call read the file again, so an edit applies without restarting the MCP server. `pairtty view` reads it once at startup, for `[viewer] theme`, and stops on the same errors. `pairtty config` checks it. Each error names the file and the key, for example `config.toml: components.define[0].name: must be PascalCase, like Risk`, and unknown keys are errors.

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

A turned-off built-in is gone from `pairtty guide` and `get_ui_guide`, and a program that calls it is rejected with ``<stdin>:3: `Image` is turned off in ~/.config/pairtty/config.toml``.

A custom component is a macro. Before validation, pairtty replaces each call with its `body`, putting each argument's text where the body names it. A missing optional argument becomes `null`. The body may call a built-in that is turned off, so `exclude` plus a define gives the agent a narrower version of a component. A body may also call another custom component. The guide lists custom components under Custom, with their arguments and example. Each `example` must pass `pairtty show`, or the config is rejected. The stored doc holds the expanded program, so the viewer draws it without the component config, and a doc drawn earlier still shows after the component config changes.

With `open` set, a render that finds no viewer showing its session splits the agent's pane and starts `pairtty view --session <this session>` in the new pane. A viewer on another session does not count, so every agent that draws gets its own viewer pane. `open = "pane"` uses the multiplexer the agent runs in, found from its pane variable. When two are set, the first in this list wins, because tmux or zellij can run inside WezTerm or kitty and the inner one holds the agent. A named value uses only that multiplexer, so `open = "tmux"` inside herdr opens nothing.

- herdr (`HERDR_PANE_ID`) runs `herdr pane split` and `herdr pane run`. `ratio` is herdr's `--ratio`. `HERDR_BIN_PATH` points at another `herdr`.
- tmux (`TMUX_PANE`) runs `tmux split-window`. `ratio` becomes `-p`, a percentage, and with `focus = false` the agent's pane keeps focus. `PAIRTTY_TMUX_BIN` points at another `tmux`.
- zellij (`ZELLIJ_PANE_ID`) runs `zellij action new-pane`. zellij splits its focused pane, which is not always the agent's, and cannot size a tiled pane, so `ratio` is ignored. With `focus = false` pairtty then runs `zellij action focus-previous-pane`. `PAIRTTY_ZELLIJ_BIN` points at another `zellij`.
- WezTerm (`WEZTERM_PANE`) runs `wezterm cli split-pane`. `ratio` becomes `--percent`, and with `focus = false` pairtty then activates the agent's pane again. `PAIRTTY_WEZTERM_BIN` points at another `wezterm`.
- kitty (`KITTY_WINDOW_ID`) runs `kitten @ launch` next to the agent's window. `ratio` becomes `--bias`. kitty needs `allow_remote_control yes` in `kitty.conf`, and only the `splits` layout puts the window beside or below the agent's. `PAIRTTY_KITTEN_BIN` points at another `kitten`.

The viewer gets the same `PAIRTTY_HOME` as the agent: herdr through `--env`, the others through an `env PAIRTTY_HOME=...` prefix on the command, since a multiplexer's server can have a different environment. `pairtty show` and `render_ui` say that pairtty opened the pane. A render within 5 seconds of a launch does not open a second pane while the first viewer starts. If the multiplexer fails, the doc is stored and the message carries its error. Outside a multiplexer, `open` changes nothing.

Ghostty, iTerm2, Windows Terminal and editors' terminals are not supported. Ghostty has no command-line split, and Windows Terminal has no Linux or macOS pairtty binary to run in it. There you run `pairtty view` in a pane yourself. Sessions still stay apart, named after the Claude Code process.

## Images

Inside a terminal with kitty graphics (herdr with `kitty_graphics = true`, kitty, Ghostty, WezTerm) `Image` transmits the PNG once and draws it with unicode placeholders. The placeholders are ordinary characters inside an Ink `<Text>` whose truecolor foreground encodes the image id, so they take part in layout, scroll and clip like any text. The encoding is in `packages/ui/src/kitty.model.ts`. The viewer asks the terminal at startup and reads the cell size in pixels to keep the aspect ratio. Other terminals see a labelled box with the file name and size. `PAIRTTY_IMAGES=0` or `1` overrides the detection.

`bun scripts/herdr-kitty.ts` runs the viewer in a throwaway named herdr session and checks that herdr answers the query and the Image draws as placeholder cells. Whether the pixels reach your screen depends on the terminal herdr itself runs in, which this box cannot see.

## How react-lang reaches Ink

react-lang's web build wraps its output in `<div>`. Ink renders only its own host elements and silently drops the rest, so the screen stays blank. react-lang also ships a React Native build whose only host elements are `View`, `Text`, `Pressable` and `ActivityIndicator` from `react-native`. `tsconfig.json` points `@openuidev/react-lang` at that build and `react-native` at `packages/ui/src/ink/native.tsx`, where `View` is an Ink `Box`. Bun applies tsconfig paths at runtime, in `bun test` and in `bun build --compile`, so no bundler plugin is involved. There is one `tsconfig.json`, at the repo root, and no package has its own: Bun takes the nearest one above the importing file, so a package tsconfig would hide the aliases from that package. `bunfig.toml` keeps the install hoisted, so the aliases also reach Ink and react-lang in the root `node_modules`.

Two more aliases live in the same block: `react-devtools-core`, which Ink imports, goes to a stub, and `string-width` goes to `packages/ui/src/ink/string-width.ts`, which calls `Bun.stringWidth` (see below). `packages/ui/test/seams.test.tsx` fails if any alias stops applying, if react-lang's web build stops emitting `<div>` (the seam may then be removable), or if the width table in `packages/ui/src/text/width.model.ts` and `Bun.stringWidth` disagree on any character pairtty draws.

## Numbers

Measured on a 16-core Linux box with `bun scripts/bench.ts`: 20 runs for `show` and `feedback`, 10 viewer starts in a 120x40 tmux pane rendering `examples/structured.oui`, images off.

|                                                          | `dist/pairtty`              | `bun packages/cli/src/cli.command.ts` |
| -------------------------------------------------------- | --------------------------- | ------------------------------------- |
| `show` cold start, spawn to exit                         | 57.8 ms median, 65.8 ms p90 | 118.9 ms median                       |
| `feedback` (loads no rendering code)                     | 30.9 ms median              | 20.2 ms median                        |
| `view` first paint, process start to first frame written | 80.9 ms median, 88.2 ms p90 | 161.0 ms median                       |
| `view` first paint seen by tmux                          | 98.0 ms median              | 180.6 ms median                       |
| Viewer RSS after first paint                             | 121.4 MB                    | 150.3 MB                              |
| Viewer RSS after 7 docs and history browsing             | 113.5 MB                    | 141.8 MB                              |

For scale, `bun -e 1` takes about 10 ms and an idle Bun process holds 31 MB.

What dominates, from `bun scripts/build.ts scripts/breakdown.ts dist/breakdown && dist/breakdown` (compiled the same way as `dist/pairtty`, three runs agree within a few ms):

| Step                                                                         | Time        | RSS after     |
| ---------------------------------------------------------------------------- | ----------- | ------------- |
| runtime start and loading the 1 MB bundle, before any pairtty code runs      | about 25 ms | 57 MB         |
| import zod, lang-core, React                                                 | 4 ms        | 60 MB         |
| import Ink (Yoga's WebAssembly, chalk, its dependency tree)                  | 13 to 14 ms | 75 MB         |
| import react-lang and pairtty's components, `createLibrary`                  | 3 ms        | 78 MB         |
| `check()`: lang-core parser from the JSON schema, parse, zod, checks         | 6 ms        | 82 MB         |
| first `renderDoc()`: react-lang parse, React render, Yoga layout, Ink output | 26 to 32 ms | 120 MB        |
| a second `renderDoc()` (Choice keys and resizes pay this)                    | 10 to 13 ms | 123 to 136 MB |

So `show` is runtime and bundle load plus Ink's import: the components import Ink at module top, and validation needs the component modules for their zod schemas. The viewer's first frame adds one cold React render with Yoga layout, which is also where the extra RSS comes from: the first render grows the heap by about 38 MB.

A stream, from `bun run bench:stream` on the same box: `examples/structured.oui` one line at a time (59 chunks) into a 120x40 viewer. The byte counts come from the viewer's reducer and paint run in the benchmark's own process, and the latency from the compiled binary and a viewer in tmux.

|                                                                          | Whole frame per chunk | Rows that differ            |
| ------------------------------------------------------------------------ | --------------------- | --------------------------- |
| Bytes painted per chunk, median                                          | 2044                  | 73                          |
| Bytes painted for the whole stream, reader following the end             | 116 KB                | 13.7 KB                     |
| Bytes painted for the whole stream, reader at the top                    | 117 KB                | 8.1 KB                      |
| A chunk written to stdin until tmux shows it, chunks 300 ms apart (n=30) |                       | 35.9 ms median, 40.5 ms max |

25 ms of that time is the viewer waiting for `docs/` to settle after a change, and one look at the tmux pane takes 2.3 ms, which bounds how exactly it is measured. `show --stream` writes at most once in 50 ms while the stream is open, so the viewer draws every write for as long as one draw fits in that time, which holds up to about 12 KB of program.

Two fixes are already in these numbers. Ink measures every cell through the `string-width` package, whose per-grapheme `\p{RGI_Emoji}` regex was half of a frame's CPU time under Bun; aliasing it to `Bun.stringWidth` cut a warm render of the example from 23 ms to 7 ms when run from source. And `bun build --compile` alone bundles and runs React's development build; `scripts/build.ts` defines `NODE_ENV=production` and turns off development JSX together, and emits bytecode. The define alone crashes the viewer, because Bun still emits `jsxDEV` calls that production React does not export.

## Development

```sh
bun run test                         # everything except e2e and conformance: lang errors, guide, seams, reducer, input parsing, text field, golden renders, package boundaries
bun run conformance                  # the OpenUI spec fixtures at a pinned upstream commit (needs git and the network once)
bun run golden                       # rewrite the golden renders after an intended rendering change
bun run screenshots                  # redraw the README images in docs/screenshots (needs tmux and dist/pairtty)
bun run e2e                          # the real CLI, MCP server and viewer, driven in private tmux servers (needs tmux)
PAIRTTY_BIN=$PWD/dist/pairtty bun run e2e   # the same suite against the compiled binary
bun run e2e:coverage                 # the e2e suite under a launcher that records which source lines it reaches
bun run herdr-kitty                  # kitty images inside a throwaway herdr session (needs herdr and dist/pairtty)
bun run bench                        # the numbers above (run `bun run build` first)
bun run bench:stream                 # bytes painted per chunk of a stream, and the time from a chunk to the frame in tmux
bun run typecheck
bun run lint                         # oxlint; warnings fail it, and so does an import against the role direction below
bun run fmt                          # oxfmt rewrites code and JSON in place (`bun run fmt:check` only checks, as CI does)
```

`bun test` on its own runs the unit tests, the e2e suite and the conformance suite, which fetches the fixtures.

To release, follow [Release](CONTRIBUTING.md#release) in CONTRIBUTING.md. `.github/workflows/release.yml` builds the four binaries on native runners, writes a `.sha256` file for each, installs each through `install.sh` and through the npm packages `scripts/npm-pack.ts` packs from it, renders a doc with each, then attaches the binaries and the npm tarballs to a GitHub Release. Pull requests that touch the workflow, `install.sh`, `scripts/build.ts`, the npm packaging or the plugin run the same builds without releasing. The `npm` job stages the packages through trusted publishing, and a maintainer approves each one on npmjs.com: `scripts/npm-publish.ts` stages the four platform packages, waits until npm serves them, and then stages `pairtty`. It skips a version that is already on npm and leaves a package npm has never seen to a hand publish, and the release job puts its files on a release that is already there, so a failed release run can be run again. The Homebrew tap rewrites its formula from the release's `.sha256` files within the hour, or right away on `workflow_dispatch` in that repository.

Every pull request that changes code adds an ADR. See [docs/adr](docs/adr/README.md).

### Packages

Dependencies point one way, and `test/boundaries.test.ts` fails on an import that goes against them or that a package does not declare.

```
@pairtty/store  <-  @pairtty/ui  <-  @pairtty/viewer  <-  pairtty (packages/cli)
```

- `packages/store` is the filesystem bus. `session/`, `doc/` and `feedback/` each hold a model (the types and what is pure) and a repository (the files under `~/.pairtty`), `viewers.repository.ts` is the registry of running viewers, and `home.repository.ts` is where the files live and how one is written whole. `prune/` decides what `pairtty prune` removes as a pure function over a listing of the sessions (`prune.model.ts`), lists and removes the files (`prune.repository.ts`), and joins the two (`prune.usecase.ts`).
- `packages/ui` is the language and the components. `registry.view.tsx` lists every component and builds the react-lang library, wrapping each renderer in a statement anchor. `lang/` is validation: `lang.model.ts` scans a program for line numbers and hints, and `lang.usecase.ts` runs lang-core, zod and the component checks. `config/` parses the `[components]` config section into the components an agent may call, and `expand.model.ts` expands custom components. `render/render.view.tsx` renders a program to ANSI lines with `ink`'s `renderToString`, and returns statement row ranges and image placements from the layout. Its `renderDoc` throws on any error, and its `renderStream` draws a program that is still arriving and returns diagnostics instead. `text/` holds the pure text renderers, the Markdown block parser and the width table. `kitty.model.ts` is the kitty placeholder encoding, `palette.model.ts` the two themes, and `image.repository.ts` the only file in the package that opens a file.
- `packages/viewer` is the viewer. `state/state.model.ts` is the state, and `state/state.usecase.ts` is a pure reducer from state and an event (a key, a mouse report, a paste, a doc) to a new state and effects. `doc.view.ts` renders the doc and splices text-field boxes in between its lines, so scrolling, painting and clicks count the same rows. `frame.view.ts` composes header, gutter, fields and footer and returns the click regions it drew, and `hitAt` maps a cell to what is there. `editor.model.ts` is the text field and `keys.model.ts` parses raw input. `paint.view.ts` turns the frame on screen and the next frame into the bytes for the rows that differ. `tui.command.ts` is the loop, and with `terminal.repository.ts` the only part that touches the terminal.
- `packages/cli` is the `pairtty` command: `cli.command.ts`, `mcp.command.ts` the MCP server, and `show/show.usecase.ts`, which both use to validate and store a doc. `show/stream.usecase.ts` is `show --stream`: it stores the text so far as chunks arrive and validates it at the end. `config/` finds, reads and checks the config file, and `panes/panes.repository.ts` opens a viewer pane in each multiplexer it knows, one table entry per multiplexer. `update/` is `pairtty update`, and `version/` compares versions and finds the plugin's.
- `packages/conformance` runs the OpenUI spec fixtures and ships nothing. `fixtures.repository.ts` fetches them at a pinned commit. For level 2, `host.model.ts` is a pure reducer from an input event to focus, drafts and effects, `host.usecase.tsx` mounts a program with Ink's `render()` and feeds it terminal bytes, and `components.view.tsx` draws the fixtures' test library. It imports `@pairtty/ui` and `@pairtty/viewer`, and no package imports it.
- `packages/e2e` is the black-box suite. It imports no other package, so it can only do what a user or agent can do. `src/harness.ts` gives each test its own `PAIRTTY_HOME` and tmux server, and fails with the screen attached when an expected state never appears.

A package's `exports` in its `package.json` is its public surface. There are no barrel files, because `pairtty feedback` must not load React and Ink just to read a file, so each entry is one module, and its subpath keeps the role suffix (`@pairtty/store/doc/doc.repository`) so the lint below can read it.

### Roles

Every source file in the four packages above `e2e` ends in the role it plays, and a role imports only the roles in its row ([ADR 0043](docs/adr/0043-a-file-name-ends-in-its-role-and-roles-import-one-way.md)). `bun run lint` fails on an import against the table, with a message that names the fix.

| Role       | File              | Holds                                                                                                    | May import                             |
| ---------- | ----------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| model      | `x.model.ts`      | types and pure functions                                                                                 | model                                  |
| repository | `x.repository.ts` | the only code that touches the world: files, the environment, the network, child processes, the terminal | model, repository                      |
| view       | `x.view.ts(x)`    | what is drawn: Ink components, frames, ANSI, text for the user                                           | model, view                            |
| usecase    | `x.usecase.ts`    | one operation, or the logic of one actor; it calls repositories, models and views                        | model, repository, view, usecase       |
| command    | `x.command.ts`    | a process entry point and its wiring: the CLI, the MCP server, the viewer loop                           | every role; only a command imports one |

A model, a view and a usecase import no `node:fs`, `node:os`, `node:child_process`, `node:net` or `bun`, and use no `process` or `Bun` global. A view that needs a file gets it passed in, as `Image` gets `files` from the render options. A noun with files of more than one role has a directory (`doc/doc.model.ts`, `doc/doc.repository.ts`); a noun with one file stays flat. The three shims under `packages/ui/src/ink` that `tsconfig.json` points at keep the names of the packages they stand in for.

## Limits

- A paste that stalls for more than a second counts as one whose end marker was lost. What arrived is pasted, and the rest then arrives as keys.
- A process that dies holding a session's cursor lock blocks its readers for 2 seconds, then a reader removes the lock. Checking its age and removing it are two steps, so if a second reader takes the lock between them, one item can reach two readers. It takes a crash inside a few milliseconds of work plus concurrent readers.
- Every key or click that changes interactive state re-renders the whole doc through React and Yoga, 10 to 13 ms in the binary. Scrolling, hover and typing in a field do not; the rendered lines are memoized.
- Every chunk of a stream parses and draws the whole text so far, 10 to 13 ms in the binary. The viewer keeps no React tree between frames, so react-lang's cache of completed statements is not used.
- A stream is drawn leniently only while it is open. A stream that ends as an invalid program is drawn as one error block, like any stored doc that fails, and what it showed before is gone from the pane.
- A program of about 0.1 MB takes the viewer 240 ms to draw for each chunk, and one of 1.2 MB takes 2.2 s and 2.3 GB, so the viewer does not keep up with a stream that large.
- A chunk clears a text selection in the pane, so text cannot be dragged over while its doc streams. The history list keeps the title a streamed doc had at its first chunk until that doc is opened.
- `render_ui` does not stream, because an MCP tool call delivers its arguments whole. Streaming is `pairtty show --stream` only.
- With custom components in the config, a streamed statement that calls one is drawn when its line ends, not while it arrives. The viewer does not read the config, so a component the config turns off is drawn while the stream is open.
- A statement cut off inside an enum argument, such as `Callout("hi", "wa`, disappears for that chunk, because lang-core checks enums only when the stream ends and the component throws on the half value.
- A `show --stream` ended by SIGKILL leaves its doc marked as streaming until the doc is replaced or cleared. A `pairtty clear` while a stream is open is undone by the next chunk.
- A reader who follows a streaming doc longer than the pane gets every row rewritten by each chunk that adds a row, because every row moves. The viewer does not use the terminal's scroll regions.
- The viewer assumes the terminal still shows what it last painted. Text another program writes into the pane stays until a resize or until those rows change.
- `show` checks a `$variable` at its starting value only. A value an action sets later is not checked, and a doc that cannot draw it becomes one error block until the variable changes again or the doc is replaced.
- A `@ToAssistant` context, and every argument of a plan, is evaluated when the doc is drawn, after the bound `$variable` takes the answer but before the plan's own steps run. In `Action([@Set($n, 2), @ToAssistant("n", {n: $n})])` the context carries the old `$n`, as it does in react-lang.
- A bound `Input` does not start its field from its variable, and a bound multi `Choice` does not start with text typed into its other option.
- A comment box goes under the statement's outermost enclosing block that is not a Stack, so a comment on a Text inside a Card or a Row opens under the whole Card or Row.
- The e2e types wide characters (fullwidth forms) with `tmux send-keys`, including one character split across two reads. A macOS IME over SSH and herdr was only checked by hand.
- `show` loads Ink, because the zod schemas live next to the Ink renderers. Splitting schemas from renderers would likely cut `show` by the 11 ms Ink import (an estimate from the breakdown, not measured), at the price of two files per component instead of one.
- The aliases in `tsconfig.json` depend on react-lang shipping a React Native build with that small set of host elements. `packages/ui/test/seams.test.tsx` is the tripwire.
- `Flow` uses a simple layered layout. Up to about 8 nodes it reads well.
- Only PNG is supported.
- The light palette needs a terminal that answers OSC 11, or `theme` set. tmux 3.0a and herdr do not answer, so there the viewer falls back to dark. tmux's changelog says tmux answers from 3.2 when it has a colour for the pane, and from 3.4 asks the outer terminal for one; those versions were not tried.
- The light palette is tuned for white and near-white backgrounds. A mid-grey background counts as light, and the light palette reads worse on it.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) has the setup, the checks to run and the ADR rule. [SECURITY.md](SECURITY.md) says how to report a vulnerability.

## License

pairtty is under the [MIT license](LICENSE).

The binary also contains the Bun runtime and the npm packages pairtty is built with. Their licenses are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md), which ships with each GitHub Release and each npm package. `pairtty licenses` prints the same file from the binary.
