---
id: 0003
title: A writer that finds its file or directory gone under a prune starts its call over instead of throwing
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/prune/prune.repository.ts
  - packages/store/src/prune/prune.usecase.ts
  - packages/store/src/doc/doc.repository.ts
  - packages/store/src/feedback/feedback.repository.ts
  - packages/store/src/home.repository.ts
checks:
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/Throws.cfg violates NoFailure
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/ThrowsTake.cfg violates NoFailure
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/Retry.cfg holds TypeOK NoFailure DrawnDocKept
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/RetryReplace.cfg holds TypeOK NoFailure
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/ReplaceLost.cfg violates DrawnDocKept
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/FeedbackLost.cfg violates NoLoss
  - bun packages/store/test/prune.live.test.ts :: NoFailure holds: a prune between saveDoc's mkdir and its first write does not make the show throw
  - bun packages/store/test/prune.live.test.ts :: NoFailure holds: a prune that removes meta.json's tmp before saveDoc renames it does not make the show throw
  - bun packages/store/test/prune.live.test.ts :: NoFailure holds: a prune between a take's mkdir of claims/ and its claim tmp does not make the take throw
  - bun packages/store/test/prune.live.test.ts :: NoFailure holds: a prune between a take's claim tmp and its link does not make the take throw
  - bun packages/store/test/prune.live.test.ts :: NoFailure holds: a prune that removes the log while a take opens it does not make the take throw
  - bun packages/store/test/prune.live.test.ts :: NoFailure holds: a prune between the viewer's mkdir and its append does not lose or fail the send
  - bun packages/store/test/prune.live.test.ts :: DrawnDocKept holds: a new doc drawn right after the prune re-lists the session stays
  - bun packages/store/test/prune.live.test.ts :: DrawnDocKept violates: a doc the agent replaces right after the prune re-lists the session is removed
  - bun packages/store/test/prune.live.test.ts :: NoLoss violates: feedback the user sends right after the prune re-lists the session is removed with it
---

# 0003. A writer under a prune starts over instead of throwing

## Context

`pairtty prune` plans to remove a session whole when every file in it is older than the cutoff. `removeOwnFiles` lists the session again just before, and gives up if anything in it is fresh. After that re-list it removes the listed docs, `feedback.jsonl`, `cursor`, `cursor.lock`, `meta.json` and `claims/`, then every `*.<pid>.<ms>.tmp` in `docs/` and in the session directory, then rmdirs both. Nothing stops another process from writing to the session after the re-list: an agent's `saveDoc`, the viewer's `appendFeedback`, or a consumer's take. The daily prune that `pairtty show` starts runs in the background, so it can run beside any of them.

`PruneLive.tla` models one prune of an idle session against one call of each writer, one action per syscall. TLC finds two counterexamples:

- `Throws.cfg`, 12 states. The prune re-lists the idle session and removes the old doc, the log and `meta.json`. The agent's `saveDoc` makes `docs/`, writes `meta.json` and the doc's tmp. The prune removes every tmp in `docs/`, and the agent's `renameSync` throws ENOENT out of `pairtty show`.
- `ThrowsTake.cfg`, 10 states. A consumer reads the log, makes `claims/` and writes its claim tmp. The prune removes `claims/`, and `linkSync` throws ENOENT out of `pairtty feedback` or `await_feedback`.

`prune.live.test.ts` drives six such interleavings through the real store, running the real `prune` inside a hook on one of the writer's syscalls. On the code before the fix, all six threw ENOENT: from `open` of `meta.json`'s tmp when the prune had removed the directory, from `rename` of that tmp when the prune had removed it, from `open` of the claim tmp, from `link` to `claims/0`, from `open` of `feedback.jsonl` in a take, and from `open` of `feedback.jsonl` in the viewer's append.

## Decision

A writer that gets ENOENT after it made its directories starts its call over. `saveDoc` and `appendFeedback` go back to their `mkdir`. A take goes back to reading the log, the way it does after EEXIST. A take opens the log before it reads the log's size, so a log removed between the two reads as no feedback. The prune itself does not change.

| Property       | Where it is guaranteed                                                                   | Result                                           |
| -------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `NoFailure`    | Every ENOENT a prune can cause sends the writer back to the start of its call            | Holds                                            |
| `DrawnDocKept` | The prune removes only the doc ids it listed, so a new doc drawn after the re-list stays | Holds for a new doc; violated for a replaced doc |
| `NoLoss`       | Nothing: feedback appended between the re-list and the removal of the log goes with it   | Violated                                         |

`Retry.cfg` and `RetryReplace.cfg` check the agent, the viewer and a consumer together, with the agent drawing a new doc or replacing the old one.

Removing only the tmp files older than the cutoff was considered instead. It would close the agent's `rename` case, but not the cases where the prune removes `docs/`, the directory or `claims/`, so writers would still need to start over. With the retry in place it adds nothing to `NoFailure`. It was not modeled.

## Rejected designs

- `Throws.cfg` and `ThrowsTake.cfg` model the code before this record (`Design = "throw"`), with the traces under Context.

## Model and code

| Model action                                                     | Code                                                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `AMkdir`, `AWriteMeta`, `ARenameMeta`, `AWriteDoc`, `ARenameDoc` | `saveDoc`: `mkdirSync(ch.docs)` and the two `atomicWrite` calls                     |
| `VMkdir`, `VAppend`                                              | `appendFeedback`                                                                    |
| `CRead`                                                          | `readNewFeedback`: `openSync`, `fstatSync`, `readSync` on one descriptor            |
| `CMkdir`, `CWriteTmp`, `CLink`                                   | `claimFeedback`: `mkdirSync(ch.claims)`, `writeFileSync(tmp)`, `linkSync`           |
| `PRelist`                                                        | `listing(ch)` and the `lastActivity` check in `removeOwnFiles`                      |
| `PRmDoc`, `PRmLog`, `PRmMeta`, `PRmClaims`                       | the `rmSync` calls in `removeOwnFiles`                                              |
| `PTmps`, `PRmdir`                                                | the `readdirSync`, tmp `rmSync` and `rmdirSync` loop over `docs/` and the directory |
| `Enoent` under `Design = "retry"`                                | the `gone(e)` branches in `saveDoc`, `appendFeedback` and `claimFeedback`           |

The model leaves out these parts:

- The plan before the re-list. The model starts from a session planned for removal whole. A partial removal (`whole: false`) does not re-check its docs, so a doc replaced any time between the plan and the removal is removed. That is a wider window for the `DrawnDocKept` hole, read from the code and not modeled.
- `cursor` and `cursor.lock`, which no writer of today's pairtty creates.
- Live viewers. The plan skips a session a viewer shows, but the viewer set is read once, before the plan.
- Several prunes at once, and a writer killed halfway.

Reverting the fix line by line: putting back the `throw` in `saveDoc` fails the two `saveDoc` tests; in `appendFeedback`, the viewer test; letting `readNewFeedback` throw when the log is gone, every take test and the `NoLoss` test; the ENOENT branch in `claimFeedback`, the two claim tests; and moving the claim tmp's write out of the `try`, the claims-to-tmp test.

## Consequences

- A writer that starts over recreates the session directory. Its files are fresh, so the next prune keeps the session.
- A prune can remove `meta.json` that an agent wrote after the re-list, while the agent's new doc stays. The session then has docs and no `meta.json`: `pairtty view` labels it without its folder, and prune does not recognize it as pairtty's until the next `saveDoc` writes `meta.json` again.
- A take that recreated `claims/` after the prune removed it, or a viewer that appended after the prune removed the log, leaves a session directory without `meta.json`, which prune never removes.
- Open hole, `NoLoss`. `FeedbackLost.cfg`, 6 states: the prune re-lists the idle session, the viewer makes the directory and appends an item, the prune removes the old doc, then the log with the item. The user's comment never reaches the agent. The test `NoLoss violates: …` reproduces it on the real code.
- Open hole, `DrawnDocKept` for a replaced doc. `ReplaceLost.cfg`, 8 states: the prune re-lists, the agent rewrites the listed doc with `--replace`, and the prune removes it. The test `DrawnDocKept violates: …` reproduces it. Closing either hole needs the prune to take the session away from writers atomically, for example by renaming the directory before it looks at it again. That is not a small change.
