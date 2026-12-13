---
name: pairtty
description: Draw a diagram, table, chart, comparison, code view, or a question with clickable answers or a text field, in the user's pairtty terminal viewer. Use only when the user asks to see something visually ("show me", "draw", "diagram this", "visualize"), or asks for a choice they can click. Do not use it for ordinary answers.
---

# pairtty

pairtty renders an OpenUI Lang program in a terminal pane running `pairtty view`. Usually the user opens that pane themselves. If their pairtty config says so and you run inside a terminal multiplexer (herdr, tmux, zellij, WezTerm or kitty), pairtty opens a viewer in a new pane of it when none shows your session, and `render_ui` or `pairtty show` reports that it did. Nothing else opens a pane, window or browser.

## Rules

- Use pairtty only when the user asked to see something visually. Answer everything else in plain text.
- Say what you drew, for example "The architecture diagram is in pairtty." Say a pane was opened only when the tool output says pairtty opened one, and then say pairtty opened it, not you.
- If the tool reports that no viewer is running, add one short line: "Run `pairtty view` in a pane to see it." Do not repeat it on later renders.
- The components in the guide depend on the user's config. Use only what `get_ui_guide` or `pairtty guide` lists, including the custom components under Custom. If a tool reports a config error, tell the user; do not try to fix their config.
- Each agent has its own session, named after its terminal pane or its Claude Code process, so you never see another agent's docs or feedback. If the tool reports the viewer is on another session, add one short line: "It's in your session; press `s` in pairtty to switch."
- Keep the chat reply short. The drawing carries the detail; do not restate it.
- When you update something you drew earlier, such as progress or steps, redraw that doc in place. Call `render_ui` with `replace` set to the id it returned in `Rendered doc <id>`, or run `pairtty show --replace <id>`, where the id is the second word of `pairtty show`'s output line. A new doc for every update piles up in the user's history.

## Setup

pairtty is a separate binary. If `command -v pairtty` finds nothing, or the MCP tools fail to start, do not draw. Tell the user that pairtty is not installed and give them these, any one of which installs the binary for their OS and CPU:

```sh
npm install -g pairtty
brew install Shinyaigeek/tap/pairtty
curl -fsSL https://raw.githubusercontent.com/Shinyaigeek/pairtty/main/install.sh | sh
```

Run one only if the user says which. The same goes for `pairtty update`, which a tool result asks about when the binary is older than the plugin; for a binary npm or Homebrew installed it prints their command instead of updating, so relay that. In Claude Code, the MCP tools start working after `/mcp` reconnects them or a new session starts. Until then, use the CLI below.

## How

With the pairtty MCP server (tools `render_ui`, `get_ui_guide`, `await_feedback`, `clear_ui`):

1. Call `get_ui_guide` once per session before your first `render_ui`.
2. Call `render_ui` with the program. If it returns `line N: message` errors, fix those statements and call it again.
3. After every render the user can answer, comment or ask from the viewer at any time, and expects you to react the moment they send, without also telling you in chat. So right after rendering, start `pairtty feedback --wait --timeout 3600` as a **background** shell command (Claude Code: Bash with `run_in_background: true`) and end your turn. When it exits you are woken with the feedback: act on it, and start a new background wait before ending that turn too. Keep exactly one wait running. Don't block your turn on `await_feedback`; use it only when you must have the answer before you can continue. Each item has `docId`, `statementId` (your statement name), `kind` (`choice`, `input`, `comment` or `ask`) and the answer, comment text, or question. A `choice`, `comment` or `input` item also carries `statement`, that statement's source, and every kind carries the doc's `title` when it has one, so you can tell what it refers to even when the doc has left your context.

Without MCP, use the CLI:

```sh
pairtty guide                       # components and syntax
pairtty show - <<'OUI'              # render; errors go to stderr as file:line: message
root = Stack([head, arch])
head = Heading("Request path")
arch = Flow([["web", "api", "HTTPS"], ["api", "db", "SQL"]], null, "LR")
OUI
pairtty feedback --wait --timeout 300   # block until the user answers or comments
```

## Writing good programs

- Arguments are positional only. Write `Callout("Done", "success")`, never `kind: "success"`. Use `null` to skip an optional argument. There are no `"""` strings; a normal string may span lines. A one-line string follows JSON escapes (`\n` for a line break, `\\*` for a literal star); a string that spans lines is taken as written (real line breaks, `\*`).
- Name statements after what they hold (`arch`, `risks`, `pick_db`). The names come back as `statementId` in feedback, and the user focuses and comments on statements, so give anything they may want to discuss its own statement.
- Pick the component that matches the content: `Flow` for architecture or pipelines, `Table` for rows of facts, `Compare` for options, `Steps` for progress, `Diff` for changes, `Choice` for a decision between a few options (add an `other` label such as `"something else"` when the answer may be none of them, rather than a separate `Input`), `Input` for a short free-text answer (a name, a number, a time window). The user clicks options, fields and Send with the mouse, so a question in the doc costs them one click, not a chat message.
- `Choice` and `Input` take two last optional arguments: `value`, a declared `$variable` the answer goes into, and `action`, an `Action([...])` plan run on Send. Use them for views the user switches without you, such as tabs: `tab = Choice("Show:", ["plan", "risks"], null, null, $tab, Action([]))` and `body = $tab == "risks" ? risks : plan`. Only a `@ToAssistant("message", context)` step reaches you, as the answer's feedback with `message`, `context` and `state`. A plan without one, such as `Action([])` or `@Set` steps alone, sends you nothing, and a `Choice` with such a plan and no other option acts on each pick, with no Send. Leave `action` out when you want the answer itself.
- Prose goes in one `Markdown` statement. Headings, lists, fenced code, pipe tables and inline markup all render (a backslash before `*`, `_`, a backtick or a backslash writes it literally), so do not split a paragraph of explanation into `Heading`, `Text` and `List` statements. Keep `Table`, `Flow`, `Steps`, `Compare`, `Choice` and `Input` for content with that shape: each is a statement the user can click and comment on, per row or per option, while a Markdown block is one statement.
- The pane is often 80 to 120 cells wide. Keep `Flow` to about 8 nodes and labels to a few words.
