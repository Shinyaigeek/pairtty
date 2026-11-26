---
id: 0009
title: A cancelled await_feedback takes nothing; the wait sleeps 1 ms between its peek and its take so a queued cancel is read first
status: proposed
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/store.ts
  - packages/cli/src/mcp.ts
  - packages/cli/src/cli.ts
checks:
  - tlc tla/FeedbackCancel/FeedbackCancel.tla tla/FeedbackCancel/NoSleep.cfg violates NoLossOnCancel
  - tlc tla/FeedbackCancel/FeedbackCancel.tla tla/FeedbackCancel/Sleep.cfg holds TypeOK AtMostOnce NoLossOnCancel
  - tlc tla/FeedbackCancel/FeedbackCancel.tla tla/FeedbackCancel/SleepAny.cfg holds TypeOK AtMostOnce
  - tlc tla/FeedbackCancel/FeedbackCancel.tla tla/FeedbackCancel/SleepLate.cfg violates NoLossOnCancel
---

# 0009. A cancelled await_feedback takes nothing

## Context

The MCP server runs each request with its own AbortController. A `notifications/cancelled` line aborts it, and the end of stdin aborts every request. `await_feedback` waits in `waitFeedback` with that signal. The server answers a request only if it was not cancelled, because the client ignores an answer to a request it cancelled. An item `waitFeedback` claimed for a cancelled request is in no answer and no longer pending, so no agent gets it.

The server is one JavaScript thread. Code runs in tasks: reading a chunk of stdin, or a timer firing. A task runs to its end, then the promise callbacks it queued run, and only then the next task starts. So the server sees a cancel only between tasks, or on a later line of the chunk it is reading. The take and the answer of one call happen in one task.

`waitFeedback` peeks without claiming. When it sees items and has a signal, it sleeps 1 ms, checks the signal, and claims. TLC checks the model of this in `FeedbackCancel.tla`, with `Design = "nosleep"` for a wait that claims in the same task as its peek. `NoSleep.cfg` finds the counterexample in 6 states: the client sends the call, the viewer sends an item, and the client sends its cancel. The server reads the call alone, claims the item in that task and answers, and the answer reaches a client that cancelled. When the call and the cancel arrive in one chunk, the server reads the cancel before the answer and drops the answer instead. The item is lost either way.

## Decision

The wait sleeps 1 ms between its peek and its claim when it has a signal. The sleep ends the task, so the event loop reads the rest of the chunk and any input already on stdin before the timer fires.

| Property         | Where it is guaranteed                                                                 | Result                                                      |
| ---------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `AtMostOnce`     | The claim is a `link(2)` on `claims/<start>` (record 0001), for the CLI and MCP alike  | Holds, also when the client cancels at any time             |
| `NoLossOnCancel` | The 1 ms sleep, the signal check after it, and the answer sent in the claim's own task | Holds for a cancel sent before the peek; see the known hole |

`Sleep.cfg` restricts the client to cancel before the server peeks for its claim. `SleepAny.cfg` lets it cancel at any time and checks only `AtMostOnce`.

## Rejected designs

`NoSleep.cfg` (`Design = "nosleep"`) violates `NoLossOnCancel`, with the trace under Context.

Known hole, kept as `SleepLate.cfg` (violates `NoLossOnCancel`, 8 states): the viewer sends two items, the client calls, the server reads the call, peeks and sleeps, wakes with no cancel read, claims both items and answers. The client sends its cancel while the answer is on the way, and ignores the answer when it arrives. The user answered a question at the moment the agent's call was interrupted, and the answer is gone. The server cannot tell whether the client read its answer before it cancelled, so putting the items back could hand them out twice. Closing it needs an acknowledgement from the agent, as the crash hole of record 0001 does.

## Model and code

| Model action | Code                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------- |
| `Send`       | `appendFeedback` from the viewer                                                                  |
| `CliTake`    | `pairtty feedback --wait` in `cli.ts`: `waitFeedback` with no signal peeks and claims in one task |
| `SendCall`   | the client writes a `tools/call` of `await_feedback`                                              |
| `SendCancel` | the client writes `notifications/cancelled` for it                                                |
| `ReadLine`   | one line of a stdin chunk in `runMcp`; a call runs `waitFeedback` up to its first `await`         |
| `WakeSleep`  | the `Bun.sleep(1)` timer: `signal.aborted`, then `takeFeedback(ch)`                               |
| `WakePoll`   | the `Bun.sleep(100)` poll timer: `signal.aborted`, the peek, and the deadline                     |
| `Respond`    | the promise callbacks after the call settles: `send` unless `cancelled.signal.aborted`            |
| `Receive`    | the client reads the answer, and ignores it if it cancelled the request                           |

`WakeSleep` waits until a cancel that was on stdin when the sleep began has been read. That is an assumption about Bun's event loop: it polls for input before it runs a timer armed after the input arrived. Without it, `Sleep.cfg` fails in 7 states, with the cancel on stdin unread while the 1 ms timer fires.

The model leaves out the end of stdin, which aborts every request like a cancel and leaves nobody to answer. It also leaves out `pairtty feedback --peek` and a wait with `consume` off, which return the pending items without claiming any, so they change nothing another waiter sees. A CLI waiter killed between its claim and its print is the crash hole of record 0001. The model counts items, not bytes, and a claim takes every pending item, as record 0001 checks it.

## Consequences

- A cancel arriving after the claim loses the claimed items, as described under Rejected designs.
- A wait that times out returns no items and claims none; items sent after it stay pending for the next call.
- Revisit this record if the server answers from more than one task, for example by streaming partial answers, or if `waitFeedback` gains an `await` between its claim and its return.
