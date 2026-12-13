# Reference

The [README](../README.md) is the short version. This page has every detail of installing pairtty, the agent setup, the commands, the viewer, the language, the feedback log and the config file.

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

Other agents that read Agent Skills (Codex, Gemini CLI, opencode, pi) use the same skill through the CLI. Put [`skills/pairtty/SKILL.md`](../skills/pairtty/SKILL.md) in the agent's skills directory, for example `~/.agents/skills/pairtty`:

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
| `pairtty licenses`                                 | Print the licenses of pairtty, Bun and the npm packages in the binary. See [License](../README.md#license).                        |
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

A bound `Choice` starts on the option its variable holds, and `show` refuses a binding to a variable with no starting value. `@OpenUrl` opens nothing: the viewer copies the link and shows it in the footer. `@Run` needs a tool, so a plan stops at the `@Run` of a `Mutation`, and the `@Run` of a `Query` fetches nothing and the plan goes on. The footer says which. The variables live in the viewer's memory with their doc. A replace keeps each variable whose declaration did not change, and leaving the doc or quitting drops them ([ADR 0063](adr/0063-choice-and-input-answer-through-openui-actions-run-by-lang-core.md)).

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

![Layout components in pairtty view](screenshots/layout.svg)

Structured, `examples/structured.oui`:

![Structured components in pairtty view](screenshots/structured.svg)

Diagram, `examples/diagram.oui`. At 100 columns the left-to-right pipeline does not fit, so it is drawn top-down:

![Two Flow diagrams in pairtty view](screenshots/diagram.svg)

Charts, `examples/charts.oui`:

![Charts in pairtty view](screenshots/charts.svg)

Code, `examples/code.oui`:

![Code and Diff in pairtty view](screenshots/code.svg)

Media, `examples/media.oui`, in a terminal without kitty graphics:

![The Image placeholder box in pairtty view](screenshots/media.svg)

Interactive, `examples/interactive.oui`:

![Choice and Input in pairtty view](screenshots/interactive.svg)

</details>

`pairtty guide` lists every argument with its type, description and an example, generated from the zod schemas. react-lang's own `library.prompt()` was not used: it drops the per-argument descriptions, prints tuples as `any[]`, and spends most of its length on forms and tool calls, which a terminal viewer does not have, and on streaming, which an agent that sends a whole program does not need.

`Markdown` draws a Markdown string with the renderers of `Heading`, `Text`, `List`, `Code`, `Table` and `Separator`, so the output matches the equivalent statements. It knows ATX and setext headings (levels 4 to 6 draw like level 3), paragraphs, bullet and numbered lists with nesting and start numbers, fenced code with a language, blockquotes, horizontal rules, pipe tables with `\|` in a cell, and inline bold, code, em and links, which draw as `text (url)`. A backslash before `*`, `_`, `` ` `` or a backslash writes the character itself, in `Markdown` and in every other text argument, and `Markdown` takes the same escape before any other ASCII punctuation, such as `\#` or `1\.`. Soft line breaks join, so prose wrapped in the source rewraps at the pane width, and a line that ends in a backslash or two spaces breaks. A fenced code block inside a list item is drawn after the list, at the left margin, and the next item continues the numbering. A Markdown statement is one statement: the user focuses and comments on the whole block, as with `Text`, not on a heading or a row inside it. Content the user may want to discuss per row still goes in `Table`, `List` or `Choice` statements.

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
