# Changelog

This file lists the user-visible changes in each pairtty release. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `pairtty show` validates an OpenUI Lang program and stores it as a doc. Errors give the line, and unknown components and names get a did-you-mean hint.
- `pairtty view`, the viewer. It shows the newest doc and follows new ones, keeps a history (`[` and `]`), and works with the mouse alone or with keys.
- Components: `Stack`, `Row`, `Card`, `Heading`, `Text`, `Separator`, `Callout`, `Table`, `List`, `KV`, `Steps`, `Tree`, `Compare`, `Flow`, `BarChart`, `Sparkline`, `LineChart`, `Progress`, `Code`, `Diff`, `Image` (kitty graphics, or a labelled box) and the interactive `Choice` and `Input`.
- Feedback: answers, comments on any statement and free-form questions go back to the agent through `pairtty feedback` and the MCP `await_feedback` tool, each item once.
- A text field for comments, questions and `Input`, with wrapping at cell width, an IME caret, multi-line entry and bracketed paste.
- Sessions: each agent draws in its own session, named after its terminal pane or its Claude Code process. The viewer switches session with `s`.
- `pairtty mcp`, a stdio MCP server with `render_ui`, `get_ui_guide`, `await_feedback` and `clear_ui`.
- `pairtty guide`, the OpenUI Lang guide generated from the component schemas.
- A Claude Code plugin with the pairtty skill and the MCP server, and `install.sh`, which installs the released binary for Linux or macOS on x64 or arm64.
- A config file that turns built-in components off, defines custom components, and opens a viewer in a new pane of herdr, tmux, zellij, WezTerm or kitty. `pairtty config` checks it.
- Drag over text in the viewer to copy it, and `y` copies the focused statement. A copy goes out as OSC 52 and to a local clipboard tool.
- `pairtty --version`. It also prints the installed plugin's version when it can find it.
- `pairtty update` replaces the binary with the latest release, or the one `--version` names.
- When the plugin is newer than the binary, `get_ui_guide` and `render_ui` start with a line that tells the agent to run `pairtty update`.

### Changed

- The viewer's labels and messages are in English.
- `install.sh` checks each download against the `.sha256` file published next to it, and installs nothing on a mismatch.

### Fixed

- Two readers waiting on feedback at once could both receive one item.
- A cancelled or abandoned `await_feedback` consumed the next answer.
- A paste split across reads could send the comment box early and run the rest as keys.
- Text left in a box was lost on moving to another doc or session.
- A malformed feedback line or doc file crashed every later read or viewer start.
- The session switcher badged sessions that another viewer already showed.
- pairtty accepted session names made only of dots.

[Unreleased]: https://github.com/Shinyaigeek/pairtty/commits/main
