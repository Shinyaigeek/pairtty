---
id: 0005
title: A running viewer stays listed with the session it shows; a reader removes only a dead viewer's own file
status: proposed
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/store.ts
checks:
  - tlc tla/ViewerRegistry/ViewerRegistry.tla tla/ViewerRegistry/Pid.cfg violates NoHiddenViewer
  - tlc tla/ViewerRegistry/ViewerRegistry.tla tla/ViewerRegistry/PidNoReuse.cfg holds TypeOK NoHiddenViewer NoGhostViewer
  - tlc tla/ViewerRegistry/ViewerRegistry.tla tla/ViewerRegistry/Instance.cfg holds TypeOK NoHiddenViewer
  - tlc tla/ViewerRegistry/ViewerRegistry.tla tla/ViewerRegistry/InstanceGhost.cfg violates NoGhostViewer
---

# 0005. A running viewer stays listed with the session it shows

## Context

Each `pairtty view` records the session it shows in `~/.pairtty/viewers/<pid>.json`. `claimViewer` writes the file with `atomicWrite` at start and on every switch, and `releaseViewer` removes it on quit. A viewer that is killed, or whose terminal closes, leaves its file. `liveViewers` reads every file, lists the ones whose pid is alive, and removes the others. Three readers call it: `pairtty show` (`where`, which decides between "here", "other" and opening a pane), `pairtty prune` (which never prunes a session a viewer shows), and `listSessions` (the viewer's `viewer` flag).

TLC finds a counterexample in `Pid.cfg` in 9 states. Viewer 1 starts with pid 1 and is killed. A reader lists `1.json`, reads it, and finds pid 1 dead. Viewer 2 starts, gets pid 1, and writes `1.json`. The reader removes `1.json`. Viewer 2 runs with no file, so every later reader misses it until it switches session. The next `pairtty show` for its session opens a second pane, and `pairtty prune` may remove the session it shows.

`PidNoReuse.cfg` shows that the hole needs pid reuse: without it, both invariants hold.

## Decision

To be decided.

## Rejected designs

`Pid.cfg` models the code before this record, with the trace under Context.

## Model and code

| Model action | Code                                                                 |
| ------------ | -------------------------------------------------------------------- |
| `Start`      | the viewer process starts, then `claimViewer` in `runViewer`         |
| `Switch`     | `claimViewer` on a `switch` effect: `atomicWrite` over its own file  |
| `Quit`       | `releaseViewer` in `quit`                                            |
| `Kill`       | the viewer dies without `quit`                                       |
| `Other`      | a program that is not a viewer takes a free pid                      |
| `List`       | `readdirSync(viewersDir())` in `liveViewers`                         |
| `Read`       | `readFileSync(path)`; a file gone since the readdir is skipped       |
| `Check`      | `pidAlive(pid)`: `process.kill(pid, 0)`                              |
| `Rm`         | `rmSync(path, { force: true })`, which removes whatever is there now |

## Consequences

To be written.
