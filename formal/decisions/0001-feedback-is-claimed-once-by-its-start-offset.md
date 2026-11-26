---
id: 0001
title: A feedback item reaches one agent once; consumers claim a range by its start offset instead of breaking a lock by its age
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/store.ts
checks:
  - tlc tla/FeedbackClaim/FeedbackClaim.tla tla/FeedbackClaim/Age.cfg violates AtMostOnce
  - tlc tla/FeedbackClaim/FeedbackClaim.tla tla/FeedbackClaim/Claim.cfg holds TypeOK AtMostOnce NoLoss
  - tlc tla/FeedbackClaim/FeedbackClaim.tla tla/FeedbackClaim/ClaimCrash.cfg holds TypeOK AtMostOnce
  - tlc tla/FeedbackClaim/FeedbackClaim.tla tla/FeedbackClaim/ClaimCrashLoses.cfg violates NoLoss
  - quint test quint/FeedbackLog/feedbackLog.qnt feedbackLog
  - quint verify quint/FeedbackLog/feedbackLog.qnt feedbackLog holds AtMostOnce InOrder NoLoss
  - quint run quint/FeedbackLog/feedbackLog.qnt feedbackLog holds AtMostOnce InOrder NoLoss
  - bun packages/store/test/feedback.claim.test.ts :: AtMostOnce holds: a consumer that stalls past the stale-lock age while claiming does not hand out the same feedback twice
  - bun packages/store/test/feedback.claim.test.ts :: NoLoss holds: feedback appended while one consumer is claiming is left for the next take
  - bun packages/store/test/feedback.conformance.test.ts :: the store hands out, keeps and clears feedback as the FeedbackLog spec does
---

# 0001. A feedback item reaches one agent once

## Context

Several processes take feedback from one session: a background `pairtty feedback --wait`, the MCP server's `await_feedback`, and a second agent sharing the pane. `takeFeedback` guarded the cursor with `cursor.lock`, created with O_EXCL. A waiter that found the lock older than two seconds (`STALE_LOCK_MS`) removed it, and the holder removed the lock path in its `finally`, whoever's lock was there by then.

TLC finds the counterexample in `Age.cfg` in 15 states. Consumer 1 takes the lock and reads the cursor and the new lines, then stalls for two seconds before writing the cursor. Consumer 2 sees the lock is old, removes it, takes it, and reads the same cursor and the same lines. Both hand the same item to their agents. The same happens without a stall when a holder dies and two waiters both see its lock as stale: the second removal deletes the lock the first waiter just took.

`feedback.claim.test.ts` drives these steps through the real `takeFeedback`. It runs the second consumer inside the first one's write of its cursor, after aging the lock file. On the code before the fix, the agents received `["one", "one"]`.

## Decision

A consumer reads the end of the claim with the largest start offset, reads the complete lines after it, and claims that range by creating `claims/<start>` with `link(2)` from a temporary file that holds the end. `link` fails with EEXIST when another consumer claimed from the same start, and the consumer reads again. No lock remains, so no waiter can remove a lock another process holds.

| Property     | Where it is guaranteed                                                | Result                                    |
| ------------ | --------------------------------------------------------------------- | ----------------------------------------- |
| `AtMostOnce` | `link(2)` on `claims/<start>`: one consumer per start offset          | Holds, with and without crashes           |
| `NoLoss`     | A claim ends at the last complete line read; later lines stay past it | Holds without crashes; see the known hole |
| `InOrder`    | Claims are contiguous and read in file order                          | Holds (Quint)                             |

## Rejected designs

- **The lock broken by its age** (`Age.cfg`, the code before this record) violates `AtMostOnce`. The trace is the one under Context.
- **A lock broken only when its holder's pid is dead** is not modeled separately. The double-waiter half of the `Age` trace still applies: both waiters see the dead pid, and the second removal deletes the first one's fresh lock.

Known hole, kept as `ClaimCrashLoses.cfg` (violates `NoLoss`): a consumer killed after its claim and before it prints or answers loses that batch. Closing it needs an acknowledgement from the agent, which neither the CLI nor MCP has.

## Model and code

| Model action        | Code                                                                             |
| ------------------- | -------------------------------------------------------------------------------- |
| `Append`            | `appendFeedback`: one `appendFileSync` of a whole line                           |
| `Acquire`           | the old `withCursorLock`: `writeFileSync(lock, "", { flag: "wx" })` succeeds     |
| `SeeStale`, `Break` | the old `statSync(lock).mtimeMs` older than `STALE_LOCK_MS`, then `rmSync(lock)` |
| `Age`               | two seconds pass with the lock at the path: the holder died or stalled           |
| `Read`, `Commit`    | the old `readNewFeedback` under the lock, then `atomicWrite(ch.cursor, next)`    |
| `Release`           | the old `rmSync(lock)` in `finally`                                              |
| `ReadClaim`         | `taken(ch)` and `readNewFeedback`                                                |
| `Link`              | `linkSync(tmp, join(ch.claims, String(seen.from)))`; EEXIST loops                |
| `Deliver`           | `takeFeedback` returns; the CLI prints, or the MCP server answers                |
| `Die`               | the process is killed between any two of these                                   |

The model counts offsets in items, not bytes; the code claims up to the last newline, so a line the viewer is still writing stays for the next take. `quint/FeedbackLog` is written at the granularity of whole calls and leaves interleavings to the TLA+ model; its conformance test replays 200 traces of 20 steps through the real store and compares what each call returns and what stays pending.

Reverting the fix line by line: replacing `linkSync` with a plain `writeFileSync` of the claim fails the `AtMostOnce` test; dropping the removal of `claims/` from `clearSession` fails the conformance test after `send → take → clear → send → take`.

## Consequences

- `claims/` gets one small file per take. `clearSession` and `pairtty prune` remove it.
- A session an older pairtty left with a `cursor` file keeps its place: with no claims yet, `taken` reads the cursor file.
- `clearSession` running while a consumer is between its read and its claim is not covered here. A claim made after the clear points past the new, shorter file, and the next lines are skipped until the file grows past it. Revisit when a model of `clearSession` against concurrent consumers exists.
