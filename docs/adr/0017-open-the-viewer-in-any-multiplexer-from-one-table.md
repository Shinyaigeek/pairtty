# Open the viewer in any multiplexer from one table

pairtty opened a viewer pane by itself only in herdr, and named a session only after a herdr or tmux pane. Users run agents in tmux, zellij, WezTerm and kitty too, and each of these can split a pane from the command line. `packages/cli/src/panes.ts` now holds a table with one entry per multiplexer: herdr, tmux, zellij, WezTerm and kitty. Each entry names the variable that holds the agent's pane, the binary to run, the variable that overrides that binary, and a `split` function that opens a pane running a command and returns the new pane's id or why it failed. Nothing outside the table branches on the multiplexer.

The same order decides both the session name and where a pane opens. `PANE_VARS` in `packages/store` lists the pane variables innermost first: `HERDR_PANE_ID`, `TMUX_PANE`, `ZELLIJ_PANE_ID`, `WEZTERM_PANE`, `KITTY_WINDOW_ID`. tmux or zellij can run inside WezTerm or kitty, and both outer and inner set their variable, but the agent sits in the inner pane. `agentSessionName` takes the first set variable, and `open = "pane"` opens in the multiplexer that owns that variable, so the viewer opens next to the pane the session is named after. The list lives in `packages/store` because `agentSessionName` is there and `packages/store` must not import `packages/cli`, which owns process spawning (ADR 0012). Moving `agentSessionName` into `packages/cli` was the other option. Exporting one constant is the smaller change, and the table refers to the variables by the `PaneVar` type, so a typo fails the typecheck.

`open = "pane"` means whichever multiplexer the agent runs in. A named value means only that multiplexer, so `open = "herdr"` keeps its old meaning and `open = "tmux"` inside herdr opens nothing.

The viewer gets `PAIRTTY_HOME` through an `env PAIRTTY_HOME=...` prefix on its command for every multiplexer except herdr, which keeps `--env`. A multiplexer's server may have started with a different environment from the agent's, and a prefix works the same in all four, while their own environment flags differ or are missing. `PAIRTTY_CONFIG` is not passed, because the viewer never reads the config: stored docs hold the expanded program (ADR 0012).

## Considered options

Ghostty, iTerm2, Windows Terminal and editors' terminals are left out. Ghostty has no command-line split, and Windows Terminal has no Linux or macOS pairtty binary to run in it. In those terminals the user runs `pairtty view` themselves, and sessions stay apart through the Claude Code process name (ADR 0016).

zellij can neither split a pane named by id nor size a tiled pane, so it splits its focused pane and ignores `ratio`. `focus = false` is a best-effort `zellij action focus-previous-pane`, and the launch counts as opened even if that call fails. zellij versions that print no pane id report the pane without one.

kitty's `kitten @ launch --match` selects a tab, not a window. pairtty passes `--match window_id:<id>` for the agent's tab and `--next-to id:<id>` for the window to split beside.

## Consequences

Only tmux is tested against the real program. zellij, WezTerm and kitty are tested with a fake binary that logs its argv and starts the viewer in the sandbox's tmux server, so a change in those tools' command lines would not show up in CI.
