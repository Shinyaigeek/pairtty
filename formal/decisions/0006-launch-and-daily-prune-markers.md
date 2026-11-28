---
id: 0006
title: Two shows at once open at most one viewer pane; two daily prunes at once are harmless
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/cli/src/panes/panes.repository.ts
  - packages/store/src/prune/prune.repository.ts
  - packages/store/src/prune/prune.usecase.ts
checks:
  - tlc tla/LaunchMarker/LaunchMarker.tla tla/LaunchMarker/Write.cfg violates AtMostOneLaunch
  - tlc tla/LaunchMarker/LaunchMarker.tla tla/LaunchMarker/Age.cfg violates AtMostOneLaunch
  - tlc tla/LaunchMarker/LaunchMarker.tla tla/LaunchMarker/ClaimRemoves.cfg violates AtMostOneLaunch
  - tlc tla/LaunchMarker/LaunchMarker.tla tla/LaunchMarker/Claim.cfg holds TypeOK AtMostOneLaunch
  - tlc tla/DailyPrune/DailyPrune.tla tla/DailyPrune/Marker.cfg violates AtMostOnePrune
  - tlc tla/DailyPrune/DailyPrune.tla tla/DailyPrune/Twice.cfg holds TypeOK NoFailure SameEnd
  - tlc tla/DailyPrune/DailyPrune.tla tla/DailyPrune/NoForce.cfg violates NoFailure
  - bun packages/cli/test/launch.test.ts :: AtMostOneLaunch holds: two shows at once for a session no viewer shows open one pane
  - bun packages/cli/test/launch.test.ts :: a show within the grace of a launch reports the viewer as starting, and one after a failed launch opens a pane
  - bun packages/store/test/prune.concurrent.test.ts :: NoFailure and SameEnd hold: a prune that runs while another removes %s throws nothing and leaves what one prune leaves
  - bun packages/store/test/prune.concurrent.test.ts :: AtMostOnePrune does not hold: two shows that claim the daily prune at once both start one
  - bun packages/store/test/prune.test.ts :: an idle session pairtty opened a viewer pane for goes whole, launch records and all
---

# 0006. Two shows at once open at most one viewer pane; two daily prunes at once are harmless

## Context

`pairtty show` and the MCP server's `render_ui` both call `showSource`. Two of them can run at once: an agent's parallel tool calls, or the CLI beside the MCP server. Each one can do two things that are meant to happen once.

- `openViewer` opens a viewer pane when no viewer shows the session. Before this record it read `<session>/viewer-launch`, and reported "starting" when the time in it was less than `LAUNCH_GRACE_MS` ago. Otherwise it wrote the time, split a pane, and removed the marker if the split failed.
- `claimDailyPrune` stats `~/.pairtty/last-prune`, skips when it is less than a day old, and otherwise writes it and spawns `pairtty prune`.

Both read and then write. TLC finds the expected counterexamples:

- `LaunchMarker/Write.cfg`, 7 states. Two shows read no marker, both write it, and both split. The user gets two viewer panes for one session.
- `DailyPrune/Marker.cfg`, 5 states. Two shows stat an old marker, both write it, and both spawn a prune.

`launch.test.ts` drives the first through the real `openViewer` with a fake tmux that logs each split. The second show runs inside the first one's next write in the session. On the code before the fix, tmux was asked for 2 splits where 1 was expected. `prune.concurrent.test.ts` drives the second through the real `claimDailyPrune`, and both calls return `true`.

## Decision

A launch is claimed as `<session>/launches/<n + 1>` with `link(2)`, where n is the newest launch, as record 0001 claims feedback. A show reads the newest launch; if it is younger than `LAUNCH_GRACE_MS`, the show reports the viewer as starting. Otherwise it links its claim, and `link` fails with EEXIST when another show claimed that number first; the show then reads again and finds the launch recent. A failed split writes time 0 into its claim and keeps it. Nothing removes a claim while the session lives, so a number is never claimed twice.

The daily prune keeps its read-then-write claim. Two prunes at once end in the state one prune leaves, so the double start costs one more pass over `~/.pairtty` and nothing else.

`pairtty prune` removes `launches/`, and the `viewer-launch` file of a pairtty from before this record, with an idle session. Before, `viewer-launch` kept the directory of any session pairtty had opened a pane for: `rmdirSync` failed on it, and the session, with no `meta.json` left, was never listed again.

| Property          | Where it is guaranteed                                                 | Result                |
| ----------------- | ---------------------------------------------------------------------- | --------------------- |
| `AtMostOneLaunch` | `link(2)` on `launches/<n + 1>`: one show per number                   | Holds (`Claim.cfg`)   |
| `AtMostOnePrune`  | Not guaranteed: `claimDailyPrune` reads `last-prune`, then writes it   | Known hole, tolerated |
| `NoFailure`       | Every removal in `removeOwnFiles` uses `force` or sits inside a `try`  | Holds (`Twice.cfg`)   |
| `SameEnd`         | `removeOwnFiles` lists a session again and skips one without meta.json | Holds (`Twice.cfg`)   |

`Claim.cfg` checks two shows that each run any number of times, splits that fail, and the grace passing, with up to 4 launches. `Twice.cfg` checks two shows and the two prunes they start over two idle sessions.

## Rejected designs

- **The marker read and then written** (`Write.cfg`), the code before this record. The trace is the one under Context.
- **The marker created with O_EXCL and removed when old** (`Age.cfg`), 13 states. A launch leaves a marker that grows old. Two shows both get EEXIST and both see it old. One removes it, creates its own and splits. The other then removes that fresh marker, creates its own and splits. This is the lock broken by its age that record 0001 rejected.
- **Claims, with a failed split removing its claim** (`ClaimRemoves.cfg`), 13 states. Show 1 claims 1, its split fails, and the grace passes. Show 2 reads 1 as old and is about to claim 2. Show 1 removes 1, runs again, reads no launch, claims 1 and opens a pane. Show 2 claims 2 and opens a second.
- **Prune removals without `force`** (`NoForce.cfg`), 11 states. A prune that finds a file already removed by the other prune throws, and leaves the rest of that session. The `meta.json` case of `prune.concurrent.test.ts` fails when `force` is replaced by an existence check.

## Model and code

| Model action (LaunchMarker) | Code                                                                           |
| --------------------------- | ------------------------------------------------------------------------------ |
| `Read`, `Write`             | the old `readFileSync(marker)` and age test, then `writeFileSync(marker, now)` |
| `Create`, `Stat`, `Break`   | the rejected O_EXCL design                                                     |
| `ReadLast`                  | `readdirSync(ch.launches)`, the largest number, and its age, in `claimLaunch`  |
| `Link`                      | `linkSync(tmp, launches/<n + 1>)`; EEXIST reads again                          |
| `Split`                     | `TABLE[mux].split`                                                             |
| `Rm`                        | after a failed split: `writeFileSync(claim, "0")`; the old `rmSync(marker)`    |
| `Tick`                      | `LAUNCH_GRACE_MS` passes                                                       |

| Model action (DailyPrune) | Code                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `Stat`, `Write`           | `claimDailyPrune`: `statSync(last-prune)`, then `writeFileSync`; `pruneDaily` spawns |
| `List`                    | `listSessionsWithFiles` and `planPrune`                                              |
| `Relist`                  | `listing(ch)` at the top of `removeOwnFiles`                                         |
| `Remove`                  | the docs, `meta.json`, `claims/`, then `rmdirSync` of the directory                  |

`Tick` in LaunchMarker cannot fire while a show is between its claim and its split. The model assumes a split finishes within the grace of its claim. A herdr split runs two commands, each with a five-second timeout, so a slow multiplexer can break the assumption, and a second show then opens a second pane; the code before this record had the same window. DailyPrune makes every session idle, so a prune removes each one whole, and leaves out the feedback, cursor and launch files, which are removed the same way as `meta.json`.

Reverting the fix: putting back the read and write of `viewer-launch` fails the `AtMostOneLaunch` test. Putting back the removal of a failed claim passes every test; that line is guarded only by `ClaimRemoves.cfg`. Dropping `launches/` and `viewer-launch` from `removeOwnFiles` fails the prune test, and the code before this record failed it with `viewer-launch` alone.

## Consequences

- Known hole, kept as `Marker.cfg` (violates `AtMostOnePrune`): two shows in the same instant can both start a daily prune. `Twice.cfg` and `prune.concurrent.test.ts` show that the two end as one does, so the claim stays a read and a write. Revisit it if a prune starts doing something that is not idempotent.
- A show killed between its claim and its split leaves a young claim with no pane. Shows in the next five seconds report a viewer as starting that never comes. The code before this record did the same.
- From reading `removeOwnFiles`, not from a model or a test: a prune killed after removing `meta.json` leaves a directory that no later prune lists, because `listing` needs `meta.json`. This record does not model kills of a prune.
- `launches/` gets one small file per pane pairtty opens for a session, until the session is pruned.
