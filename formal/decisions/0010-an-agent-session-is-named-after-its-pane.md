---
id: 0010
title: An agent's CLI and MCP server name their session after the first pane variable they see; agents in different panes can still share a session
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/session/session.repository.ts
  - packages/store/src/session/session.model.ts
  - packages/cli/src/cli.command.ts
checks:
  - quint verify quint/SessionName/sessionName.qnt today violates Distinct
  - quint verify quint/SessionName/sessionName.qnt instance holds Distinct
  - quint test quint/SessionName/sessionName.qnt today
  - quint test quint/SessionName/sessionName.qnt instance
  - bun packages/store/test/session-name.test.ts :: the session is --session, then PAIRTTY_SESSION, then the first pane variable in PANE_VARS, then the Claude Code process
  - bun packages/store/test/session-name.test.ts :: Distinct holds: agents in two panes of one tmux server get different sessions
  - bun packages/store/test/session-name.test.ts :: Distinct open hole: agents in the first pane of two tmux servers share a session
  - bun packages/store/test/session-name.test.ts :: Distinct open hole: an agent in zellij pane 1 inside WezTerm pane 0 and an agent in WezTerm pane 1 share a session
  - bun packages/store/test/session-name.test.ts :: Distinct open hole: agents in two tmux panes inside one herdr pane share the herdr pane's session
---

# 0010. An agent's session is named after its pane

## Context

Every pairtty process of one agent has to write to the same directory under `~/.pairtty`. `render_ui` from the MCP server writes docs there, and `pairtty feedback` or `await_feedback` takes the user's answers from there. The CLI and the MCP server are separate processes. Claude Code starts the MCP server once, and starts the CLI from its Bash tool for each command. Both pick the session with `agentSessionName` in `cli.command.ts`, at start. The name is `--session`, else `PAIRTTY_SESSION`, else the first of `PANE_VARS` that is set (`HERDR_PANE_ID`, `TMUX_PANE`, `ZELLIJ_PANE_ID`, `WEZTERM_PANE`, `KITTY_WINDOW_ID`), else `claude-<pid>` of the nearest `claude` ancestor, else `default`. Characters other than letters, digits, `.`, `_` and `-` become `_`. Both processes inherit the agent's environment and descend from the same Claude Code process, so they get the same name.

Two agents in different panes should get different names. Otherwise one agent's docs appear in the other's viewer, and the user's answer to one agent can reach the other.

`sessionName.qnt` models two agents, each in a stack of one or two panes: a pane of a terminal or multiplexer, and maybe a pane of a multiplexer inside it. Each pane has a kind, the server it belongs to, and an id. `quint verify` on module `today` finds a counterexample in the initial state: two herdr servers that both number their first pane 0. The `run` scenarios name three such collisions, and the tests and runs below show them on the real code:

- **Two servers of one kind.** `tmux -L a` and `tmux -L b` both number their first pane `%0`. Running the real `agentSessionName` in a pane of each printed `_0` twice on this machine. Two kitty processes would likely do the same with their window ids, if each counts its own from 1; that is a guess, not run here.
- **Two kinds with the same id.** An agent in zellij pane 1, inside WezTerm pane 0, gets `1`. An agent in WezTerm pane 1 gets `1` too.
- **A multiplexer inside one later in `PANE_VARS`.** A tmux server started inside herdr pane `h1` passes `HERDR_PANE_ID` on to every pane it opens. Running the real `agentSessionName` in panes `%0` and `%1` of such a server printed `p1` twice for `HERDR_PANE_ID=p1`. The order of `PANE_VARS` assumes the multiplexer earlier in the list is the inner one.

## Decision

The name stays as it is. The collisions above are an open hole.

| Property   | Where it is guaranteed                                                                | Result                                    |
| ---------- | ------------------------------------------------------------------------------------- | ----------------------------------------- |
| Agreement  | `cli.command.ts` calls `agentSessionName` for every command, `pairtty mcp` among them | Holds while both see the same environment |
| `Distinct` | The pane id of the first pane variable set                                            | Holds within one server; see Context      |

## Rejected designs

`today` (`DESIGN = "pane"`, the code) violates `Distinct`, with the counterexamples under Context.

`instance` (`DESIGN = "instance"`) names the session after every pane variable that is set, each with its kind and its server. It holds `Distinct` over all 195,472 pairs of stacks the model allows. It is not adopted here. Which variable names a server is a guess for each kind: `TMUX` holds the tmux socket path, `ZELLIJ_SESSION_NAME` the zellij session, `WEZTERM_UNIX_SOCKET` the WezTerm mux, and `KITTY_PID` the kitty process. The herdr equivalent is unknown. Changing the name also moves every agent to a new session. An MCP server started before the update keeps the old name until Claude Code restarts it, while each new CLI uses the new one. For that time the two halves of one agent disagree, which breaks the rule this record is about. The change needs a plan for that.

## Model and code

| Model            | Code                                                                                |
| ---------------- | ----------------------------------------------------------------------------------- |
| `env(stack)`     | the pane variables a process inherits; an inner pane of the same kind replaces them |
| `firstSet`       | `PANE_VARS.map((v) => process.env[v]).find(Boolean)`                                |
| `name`, `"pane"` | `agentSessionName()` with no flag and no `PAIRTTY_SESSION`; `%` becomes `_`         |
| `"claude"` names | `claudeSession()`: each agent has its own Claude Code process                       |
| `coexist`        | two agents can run at once: different innermost panes, one stack above each server  |

The model leaves out `--session` and `PAIRTTY_SESSION`, which the user sets on purpose, and pane ids other than digits. It assumes the CLI and the MCP server see the same pane variables. The Bash tool and the MCP server both inherit Claude Code's environment, but a shell profile that exports `PAIRTTY_SESSION` or a pane variable would change only the CLI's.

`session-name.test.ts` calls the real `agentSessionName` with the variables each agent's processes would see, one table row per rule and one test per collision. The collision tests pass today because they assert the shared name; they fail when a fix lands, so the record has to change with it. The test for two tmux servers only shows that equal variables give equal names. The tmux runs under Context are what show that two servers really hand out equal variables.

Reverting parts of the rule, each run on this branch: putting `TMUX_PANE` before `HERDR_PANE_ID` fails the table test and the herdr collision test, and dropping the `_` replacement fails the table test. No test failed on the code as it is: this record writes down the rule the code keeps and the holes it leaves.

## Consequences

- Two agents in one multiplexer server, or in one terminal with no multiplexer, get different sessions.
- The collisions under Context stay open. A user who hits one can give each agent its own `PAIRTTY_SESSION`.
- Revisit this record before adding a variable to `PANE_VARS` or changing its order, and before any change to how the name is built.
