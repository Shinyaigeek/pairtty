import { expect, test } from "bun:test";
import { agentProcess, agentSessionName, PANE_VARS } from "../src/store.ts";

type Env = Partial<Record<(typeof PANE_VARS)[number] | "PAIRTTY_SESSION", string>>;

/** The session an agent's CLI and MCP server pick, given the variables their processes see. */
function nameIn(env: Env, explicit?: string): string {
  const keys = [...PANE_VARS, "PAIRTTY_SESSION"] as const;
  const saved = keys.map((k) => process.env[k]);
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, env);
  try {
    return agentSessionName(explicit);
  } finally {
    keys.forEach((k, i) => (saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i])));
  }
}

test("the session is --session, then PAIRTTY_SESSION, then the first pane variable in PANE_VARS, then the Claude Code process", () => {
  const claude = agentProcess();
  const rows: [Env, string | undefined, string][] = [
    [{ TMUX_PANE: "%3", PAIRTTY_SESSION: "pinned" }, "flag", "flag"],
    [{ TMUX_PANE: "%3", PAIRTTY_SESSION: "pinned" }, undefined, "pinned"],
    [{ HERDR_PANE_ID: "h1", TMUX_PANE: "%3", ZELLIJ_PANE_ID: "4", WEZTERM_PANE: "5", KITTY_WINDOW_ID: "6" }, undefined, "h1"],
    [{ TMUX_PANE: "%3", ZELLIJ_PANE_ID: "4", WEZTERM_PANE: "5" }, undefined, "_3"],
    [{ ZELLIJ_PANE_ID: "4", WEZTERM_PANE: "5", KITTY_WINDOW_ID: "6" }, undefined, "4"],
    [{ WEZTERM_PANE: "5", KITTY_WINDOW_ID: "6" }, undefined, "5"],
    [{ KITTY_WINDOW_ID: "6" }, undefined, "6"],
    [{ PAIRTTY_SESSION: "a/b c" }, undefined, "a_b_c"],
    [{}, undefined, claude === null ? "default" : `claude-${claude}`],
  ];
  expect(rows.map(([env, flag]) => nameIn(env, flag))).toEqual(rows.map(([, , name]) => name));
});

test("Distinct holds: agents in two panes of one tmux server get different sessions", () => {
  expect(nameIn({ TMUX_PANE: "%0" })).not.toBe(nameIn({ TMUX_PANE: "%1" }));
});

test("Distinct open hole: agents in the first pane of two tmux servers share a session", () => {
  // `tmux -L a` and `tmux -L b` both number their first pane %0.
  expect(nameIn({ TMUX_PANE: "%0" })).toBe(nameIn({ TMUX_PANE: "%0" }));
});

test("Distinct open hole: an agent in zellij pane 1 inside WezTerm pane 0 and an agent in WezTerm pane 1 share a session", () => {
  expect(nameIn({ WEZTERM_PANE: "0", ZELLIJ_PANE_ID: "1" })).toBe(nameIn({ WEZTERM_PANE: "1" }));
});

test("Distinct open hole: agents in two tmux panes inside one herdr pane share the herdr pane's session", () => {
  // A tmux server started in herdr pane h1 passes HERDR_PANE_ID on to every pane it opens.
  expect(nameIn({ HERDR_PANE_ID: "h1", TMUX_PANE: "%0" })).toBe(nameIn({ HERDR_PANE_ID: "h1", TMUX_PANE: "%1" }));
});
