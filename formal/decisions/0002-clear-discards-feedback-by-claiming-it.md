---
id: 0002
title: Clearing a session claims its pending feedback instead of deleting the log under a consumer
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/session/session.repository.ts
  - packages/store/src/feedback/feedback.repository.ts
checks:
  - tlc tla/FeedbackClear/FeedbackClear.tla tla/FeedbackClear/DeleteLoses.cfg violates NoLoss
  - tlc tla/FeedbackClear/FeedbackClear.tla tla/FeedbackClear/DeleteThrows.cfg violates NoFailure
  - tlc tla/FeedbackClear/FeedbackClear.tla tla/FeedbackClear/Discard.cfg holds TypeOK AtMostOnce NoLoss NoFailure
  - bun packages/store/test/feedback.clear.test.ts :: NoLoss holds: feedback sent after a clear that ran under a consumer's take is handed out
  - bun packages/store/test/feedback.clear.test.ts :: NoFailure holds: a clear between a consumer's read and its claim does not make the take throw
  - bun packages/store/test/feedback.conformance.test.ts :: the store hands out, keeps and clears feedback as the FeedbackLog spec does
---

# 0002. Clearing a session claims its pending feedback

## Context

Record 0001 left `clearSession` against a concurrent consumer open. `clearSession` removed `feedback.jsonl` and then `claims/`, and a new log started at offset 0. A consumer between reading the log and linking its claim did not see that.

TLC finds two counterexamples:

- `DeleteLoses.cfg`, 8 states. The viewer sends item 1, a consumer reads it, the clear removes the log, the viewer sends item 2 into a new log, the clear removes `claims/`, and the consumer recreates `claims/` and links `claims/0` ending after item 1. Item 2 now lies before the last claim's end, and no take returns it.
- `DeleteThrows.cfg`, 7 states. The clear removes `claims/` between the consumer's `mkdirSync` and its `linkSync`, and `takeFeedback` throws ENOENT to `pairtty feedback` or `await_feedback`.

`feedback.clear.test.ts` drives both through the real store, running the clear inside the consumer's `mkdirSync` of `claims/` and inside its write of the claim's temporary file. On the code before the fix, the first test received `[]` where `["two"]` was sent after the clear, and the second threw.

## Decision

`clearSession` removes the docs and the session's `meta.json`, and claims the pending feedback through the same `claimFeedback` a consumer uses, handing it to nobody. The log and `claims/` stay. A consumer that read the same lines either linked its claim first, and its agent gets them, or finds the start taken and reads on from the clear's claim.

| Property     | Where it is guaranteed                                                       | Result |
| ------------ | ---------------------------------------------------------------------------- | ------ |
| `NoLoss`     | Offsets never restart, so a claim cannot point past lines sent after a clear | Holds  |
| `NoFailure`  | Nothing removes `claims/` while the session lives                            | Holds  |
| `AtMostOnce` | The clear's claim is one more `link(2)` on `claims/<start>` (record 0001)    | Holds  |

`Discard.cfg` checks two consumers, the clear and the viewer sending three items.

## Rejected designs

`DeleteLoses.cfg` and `DeleteThrows.cfg` model the code before this record, with the traces under Context.

## Model and code

| Model action                | Code                                                                       |
| --------------------------- | -------------------------------------------------------------------------- |
| `Send`                      | `appendFeedback`                                                           |
| `Read`                      | `taken(ch)` and `readNewFeedback`, for a consumer and for the clear        |
| `Mkdir`                     | `mkdirSync(ch.claims, { recursive: true })` in `claimFeedback`             |
| `Link`                      | `linkSync(tmp, join(ch.claims, String(seen.from)))`                        |
| `RemoveLog`, `RemoveClaims` | the old `rmSync(ch.feedback)` and `rmSync(ch.claims, { recursive: true })` |

The model leaves out the docs and `meta.json`, which no consumer reads, and `pairtty prune`, which removes a whole session only after it has been idle past the cutoff and re-lists it just before.

Reverting the fix: putting the two removals back in place of `claimFeedback(ch, false)` fails both tests in `feedback.clear.test.ts`. The conformance test of record 0001 still passes after the revert, because it calls `clearSession` between whole takes; the interleaving is guarded by the TLA+ model and the two tests.

## Consequences

- A cleared session keeps its log and claims until `pairtty prune` removes the session. A session cleared often keeps a log of everything sent to it.
- A `cursor` file an older pairtty left is not removed by a clear, because with no claims it still says where the pending feedback starts.
