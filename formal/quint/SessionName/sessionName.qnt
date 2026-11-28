// Which session two agents write to: agentSessionName in packages/store/src/feedback/feedback.repository.ts.
// An agent's CLI and its MCP server both run with the agent's environment, so they
// agree on the name. Two agents in different panes should get different names.
//
// An agent runs in a stack of one or two panes, outermost first: a pane of a terminal
// or multiplexer, and inside it maybe a pane of another multiplexer. A plain terminal
// sets no variable. Each pane is a pane id inside one running server of its kind. A pane sets its kind's variable for everything started in it, and a
// multiplexer passes the variables it was started with on to its own panes.
module sessionName {
  // "pane": today's code. The first of PANE_VARS that is set, with "%" made "_".
  // "instance": every pane in the stack, each with its kind and its server.
  const DESIGN: str

  type Pane = { kind: str, server: int, id: int }
  type Name = Set[{ tag: str, server: int, id: int }]

  pure val PANE_VARS = ["herdr", "tmux", "zellij", "wezterm", "kitty"]
  pure val MUXES = Set("herdr", "tmux", "zellij", "wezterm", "kitty")
  pure val SERVERS = Set(1, 2)
  pure val IDS = Set(0, 1)

  pure def panes(kinds: Set[str]): Set[Pane] =
    tuples(kinds, SERVERS, IDS).map(((k, s, i)) => { kind: k, server: s, id: i })

  pure val STACKS: Set[List[Pane]] =
    panes(MUXES.union(Set("plain"))).map(t => [t]).union(tuples(panes(MUXES.union(Set("plain"))), panes(MUXES)).map(((t, m)) => [t, m]))

  // The pane variables the agent sees: an inner pane of the same kind replaces the outer one's.
  pure def env(stack: List[Pane]): str -> Pane =
    stack.foldl(Map(), (m, p) => if (p.kind == "plain") m else m.put(p.kind, p))

  pure def firstSet(e: str -> Pane): str =
    PANE_VARS.foldl("", (found, v) => if (found == "" and e.keys().contains(v)) v else found)

  // Outside any pane the name is claude-<pid> of the agent's own Claude Code process.
  pure def name(stack: List[Pane], agent: int): Name =
    val e = env(stack)
    if (e.keys() == Set()) Set({ tag: "claude", server: 0, id: agent })
    else if (DESIGN == "pane")
      val k = firstSet(e)
      Set({ tag: if (k == "tmux") "_" else "", server: 0, id: e.get(k).id })
    else e.keys().map(k => { tag: k, server: e.get(k).server, id: e.get(k).id })

  pure def last(s: List[Pane]): Pane = s[s.length() - 1]

  // Two agents can run at once: each sits in its own innermost pane, no agent sits in a
  // pane another agent's multiplexer runs in, and one server has one stack above it.
  pure def coexist(a: List[Pane], b: List[Pane]): bool = and {
    last(a) != last(b),
    not(b.indices().exists(i => b[i] == last(a))),
    not(a.indices().exists(i => a[i] == last(b))),
    a.indices().forall(i => b.indices().forall(j =>
      (a[i].kind == b[j].kind and a[i].server == b[j].server) implies
        (i == j and a.slice(0, i) == b.slice(0, j)))),
  }

  var a: List[Pane]
  var b: List[Pane]

  action init = nondet x = STACKS.oneOf() nondet y = STACKS.oneOf() all { coexist(x, y), a' = x, b' = y }
  action step = all { a' = a, b' = b }

  // Two agents in different panes write to different sessions.
  val Distinct = name(a, 1) != name(b, 2)

  pure val plain = { kind: "plain", server: 1, id: 0 }
  pure def collidesToday(x: List[Pane], y: List[Pane]): bool =
    if (DESIGN == "pane") name(x, 1) == name(y, 2) else name(x, 1) != name(y, 2)

  run tmuxPanesDifferTest =
    assert(name([plain, { kind: "tmux", server: 1, id: 0 }], 1) != name([plain, { kind: "tmux", server: 1, id: 1 }], 2))

  run twoTmuxServersTest =
    assert(collidesToday([plain, { kind: "tmux", server: 1, id: 0 }], [plain, { kind: "tmux", server: 2, id: 0 }]))

  run zellijInWeztermTest =
    assert(collidesToday([{ kind: "wezterm", server: 1, id: 0 }, { kind: "zellij", server: 1, id: 1 }], [{ kind: "wezterm", server: 1, id: 1 }]))

  run tmuxInHerdrTest =
    val herdr = { kind: "herdr", server: 1, id: 1 }
    assert(collidesToday([herdr, { kind: "tmux", server: 1, id: 0 }], [herdr, { kind: "tmux", server: 1, id: 1 }]))
}

module today {
  import sessionName(DESIGN = "pane").*
}

module instance {
  import sessionName(DESIGN = "instance").*
}
