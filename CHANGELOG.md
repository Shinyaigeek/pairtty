# Changelog

This file lists the user-visible changes in each pairtty release. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The README and the site no longer hold the OpenUI conformance table. `bun run conformance` still runs the fixtures and prints the table.

## [0.3.0] - 2026-12-20

### Changed

- The README and the site say only what a user needs to start. The spec's client checklist, the benchmark tables and the per-multiplexer notes are no longer in them. The long README is in git at tag `v0.2.1`. The binary behaves as 0.2.1 does.

## [0.2.1] - 2026-12-13

### Added

- `Choice` and `Input` answer through OpenUI actions. Two last optional arguments, `value`, a `$variable` the answer goes into, and `action`, an `Action([...])` plan, run on Send in thesys' runtime, `@openuidev/lang-core/runtime`. `@Set` and `@Reset` change state and the viewer draws the doc again with it, so a `Choice` can switch tabs or filters without a round trip to the agent. Each `@ToAssistant` step sends the answer to the agent with `message`, `context` and `state` added to its feedback, and a plan without one sends nothing. A `Choice` with such a plan and no other option runs it on each pick and draws no `[Send]`. `@OpenUrl` is copied and shown, not opened, and `@Run` stops the plan with a notice, since pairtty calls no tools. A `Choice` or `Input` without the new arguments sends the same feedback as before.
- `examples/interactive.oui` switches its comparison between trade-offs and costs with a bound `Choice`.

### Fixed

- The viewer placed a statement, and the click targets of a `Choice`, where react-lang's first pass drew them, before the doc's `$variables` held their values. A doc whose layout depends on a `$variable` now takes clicks where it is drawn.

## [0.2.0] - 2026-12-09

### Added

- `pairtty show --stream` draws a program as it arrives on stdin, chunk by chunk, for example a model's output piped in. Every frame shows what has arrived with no placeholder for what has not, the header shows `▸ streaming`, and an unknown component or a component that throws costs only its own block and is named under the doc. When stdin ends the program is validated as `show` validates it.
- `bun run conformance` runs the OpenUI spec's conformance fixtures from a pinned commit of `thesysdev/openui`. The README has a table of the result. Level 1 measures `@openuidev/lang-core`, the parser pairtty ships, and 59 of 59 cases pass.
- `bun run conformance` also runs level 2 of the fixtures, the 12 interaction cases, against a test host: a live Ink mount of the fixtures' test components that takes mouse reports and keys as terminal bytes. Each case runs once by mouse and once by keys alone, and 12 of 12 pass. The column does not measure `pairtty view`.

### Fixed

- `pairtty show` and `render_ui` accept an argument that is an expression: an operator, a ternary, `name.field`, a `{key: value}` object, a `$state` variable or an `@` built-in. They refused these as named arguments or as the wrong type, although the renderer drew them. An argument is now checked as the value it evaluates to. A `Query` or `Mutation` is accepted with a warning that pairtty calls no tools.
- `show` and `render_ui` refuse a program that grows past 1,000,000 characters once each statement is copied to where it is used, and warn about a `Choice` or `Input` that is not a statement of its own, since the user cannot answer it.
- A `title` with an escape JSON does not have, such as `\'`, no longer ends `pairtty show` with a stack trace. The doc is stored without a title.
- A control character in a doc's title or in an error drawn by the viewer is replaced, where it reached the terminal as written.

### Changed

- The viewer writes only the rows that changed since its last paint, where it wrote the whole pane on every key, click and new doc.
- A doc replaced while you read it keeps the statement at the top of the pane at the top, where it kept the row number. A replace that adds or removes rows above your place no longer moves it.
- The README opens with a picture of both panes: a request typed to the agent on the left, and `pairtty view` drawing the answer on the right. The site's first picture shows the same exchange.
- `install.sh` and the npm package's README end by naming the next step, the Claude Code plugin or the skill for another agent. The README has `Agents` right after `Install`, with a `curl` command that fetches the skill without a clone.

## [0.1.2] - 2026-12-06

### Changed

- A release reaches npm through staged publishing: the release workflow stages each package, and a maintainer approves it on npmjs.com. 0.1.1 is on GitHub and Homebrew only, because npm refused the workflow's direct publish.

## [0.1.1] - 2026-12-06

### Fixed

- A release publishes the `pairtty` npm package only after npm serves the package of every OS and CPU. For a few minutes after 0.1.0 came out, `npm install -g pairtty` installed a `pairtty` that could not find its binary.

## [0.1.0] - 2026-12-06

### Added

- `pairtty show` validates an OpenUI Lang program and stores it as a doc. Errors give the line, and unknown components and names get a did-you-mean hint.
- `pairtty view`, the viewer. It shows the newest doc and follows new ones, keeps a history (`[` and `]`), and works with the mouse alone or with keys.
- Components: `Stack`, `Row`, `Card`, `Heading`, `Text`, `Separator`, `Callout`, `Table`, `List`, `KV`, `Steps`, `Tree`, `Compare`, `Flow`, `BarChart`, `Sparkline`, `LineChart`, `Progress`, `Code`, `Diff`, `Image` (kitty graphics, or a labelled box) and the interactive `Choice` and `Input`.
- Feedback: answers, comments on any statement and free-form questions go back to the agent through `pairtty feedback` and the MCP `await_feedback` tool, each item once.
- A text field for comments, questions and `Input`, with wrapping at cell width, an IME caret, multi-line entry and bracketed paste.
- Sessions: each agent draws in its own session, named after its terminal pane or its Claude Code process. The viewer switches session with `s`.
- `pairtty mcp`, a stdio MCP server with `render_ui`, `get_ui_guide`, `await_feedback` and `clear_ui`.
- `pairtty guide`, the OpenUI Lang guide generated from the component schemas.
- A Claude Code plugin with the pairtty skill and the MCP server, and `install.sh`, which installs the released binary for Linux or macOS on x64 or arm64 after checking it against the `.sha256` file published next to it.
- A config file that turns built-in components off, defines custom components, and opens a viewer in a new pane of herdr, tmux, zellij, WezTerm or kitty. `pairtty config` checks it.
- Drag over text in the viewer to copy it, and `y` copies the focused statement. A copy goes out as OSC 52 and to a local clipboard tool.
- `pairtty --version`. It also prints the installed plugin's version when it can find it.
- `pairtty update` replaces the binary with the latest release, or the one `--version` names, after the same checksum check.
- When the plugin is newer than the binary, `get_ui_guide` and `render_ui` carry a line that tells the agent to ask the user whether to run `pairtty update`.
- A logo, at the top of the README, and the site at `https://shinyaigeek.github.io/pairtty/`: a landing page, and documentation generated from the README, the CHANGELOG and the ADRs.
- `npm install -g pairtty`. The `pairtty` package depends on one package per OS and CPU and runs the release binary npm fetched for the machine. The tarballs are attached to each GitHub Release too.
- `brew install Shinyaigeek/tap/pairtty`, from a tap whose formula follows the latest release's checksums.
- The README lists four ways to install, npm, Homebrew, the release binary checked by hand, and `install.sh`, and `pairtty update` prints the package manager's own command for a binary npm or Homebrew installed instead of replacing it.
- `pairtty licenses` prints the licenses of pairtty, the Bun runtime and the npm packages built into the binary. The same text, `THIRD_PARTY_LICENSES.md`, ships with each GitHub Release and in every npm package, which now carry pairtty's LICENSE too.

[Unreleased]: https://github.com/Shinyaigeek/pairtty/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/Shinyaigeek/pairtty/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/Shinyaigeek/pairtty/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/Shinyaigeek/pairtty/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/Shinyaigeek/pairtty/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/Shinyaigeek/pairtty/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/Shinyaigeek/pairtty/releases/tag/v0.1.0
