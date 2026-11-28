---
id: 0005
title: A running viewer stays listed with the session it shows; a reader removes only a dead viewer's own file
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/feedback/feedback.repository.ts
checks:
  - tlc tla/ViewerRegistry/ViewerRegistry.tla tla/ViewerRegistry/Pid.cfg violates NoHiddenViewer
  - tlc tla/ViewerRegistry/ViewerRegistry.tla tla/ViewerRegistry/PidNoReuse.cfg holds TypeOK NoHiddenViewer NoGhostViewer
  - tlc tla/ViewerRegistry/ViewerRegistry.tla tla/ViewerRegistry/Instance.cfg holds TypeOK NoHiddenViewer
  - tlc tla/ViewerRegistry/ViewerRegistry.tla tla/ViewerRegistry/InstanceGhost.cfg violates NoGhostViewer
  - bun packages/store/test/viewers.test.ts :: NoHiddenViewer holds: a reader that found a dead viewer's file does not remove the file of a new viewer with the same pid
  - bun packages/store/test/viewers.test.ts :: a reader lists a running viewer with the session it switched to, and drops the file of a dead one
---

# 0005. A running viewer stays listed with the session it shows

## Context

Each `pairtty view` records the session it shows in a file under `~/.pairtty/viewers/`. `claimViewer` writes the file with `atomicWrite` at start and on every switch, and `releaseViewer` removes it on quit. A viewer that is killed, or whose terminal closes, leaves its file. `liveViewers` reads every file, lists the ones whose pid is alive, and removes the others. Three readers call it: `pairtty show` (`where`, which decides between "here", "other" and opening a pane), `pairtty prune` (which never prunes a session a viewer shows), and `listSessions` (the viewer's `viewer` flag).

Before this record the file was `viewers/<pid>.json`. TLC finds a counterexample in `Pid.cfg` in 9 states. Viewer 1 starts with pid 1 and is killed. A reader lists `1.json`, reads it, and finds pid 1 dead. Viewer 2 starts, gets pid 1, and writes `1.json`. The reader removes `1.json`. Viewer 2 runs with no file, so every later reader misses it until it switches session. The next `pairtty show` for its session opens a second pane, and `pairtty prune` may remove the session it shows.

`PidNoReuse.cfg` shows that the hole needs pid reuse: without it, both invariants hold.

`viewers.test.ts` drives the steps through the real `liveViewers`. The test writes `<pid>.json` for a dead viewer with the test's own pid, and stubs `process.kill` so that the reader's `pidAlive` first runs `claimViewer` and then reports the pid dead. On the code before the fix, the next `liveViewers` returned `[]` where the running viewer was expected.

## Decision

Each viewer writes `viewers/<pid>-<token>.json`, with a token it picks once at start. No two processes write one name, so the file a reader removes after finding its pid dead belongs to the viewer that died. Readers take the pid from the file's contents, as before, so a file an older pairtty wrote is still read and still removed when its pid is dead.

| Property         | Where it is guaranteed                                                 | Result                                     |
| ---------------- | ---------------------------------------------------------------------- | ------------------------------------------ |
| `NoHiddenViewer` | The token in the file name: a reader removes only a dead viewer's file | Holds (`Instance.cfg`), with pid reuse     |
| `NoGhostViewer`  | `pidAlive`, which cannot tell a reused pid from the viewer's           | Holds only without pid reuse; a known hole |

`Instance.cfg` checks two viewers that start, switch, quit and get killed, one reader, two pids that are reused by viewers and by other programs, and two sessions.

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

The model treats `atomicWrite` as one step, because `renameSync` replaces the file whole and a reader never sees half of it. It leaves out the temporary file `atomicWrite` leaves when a viewer is killed between its write and its rename; readers skip it, since its name does not end in `.json`, and nothing removes it. It leaves out the time between a viewer's start and its first `claimViewer`, when no reader can list it; record 0006 covers that window for `pairtty show`.

Reverting the fix: putting back `${process.pid}.json` fails the `NoHiddenViewer` test.

## Consequences

- Known hole, kept as `InstanceGhost.cfg` (violates `NoGhostViewer`), 4 states. Viewer 1 starts with pid 1 and is killed. Before any reader runs, viewer 2 starts and gets pid 1. Readers now list viewer 1's file as live with viewer 1's session, until pid 1 exits. `pairtty show` for that session says a viewer shows it when none does, and opens no pane. The code before this record had the same hole when another program took the pid; when a viewer took it, its write replaced the old file. Closing it needs a check that the process at the pid is the one that wrote the file, such as its start time, which `kill(pid, 0)` does not give. Any reader that runs between the death and the reuse removes the file, and every `pairtty show` is a reader, so the window is short in practice.
- A file name in `viewers/` no longer says the pid. Read the pid from the contents.
