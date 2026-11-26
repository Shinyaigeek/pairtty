---
id: 0001
title: A feedback item reaches one agent once; consumers claim a range by its start offset instead of breaking a lock by its age
status: proposed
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
  - bun packages/store/test/feedback.conformance.test.ts :: the store hands out, keeps and clears feedback as the FeedbackLog spec does
---

# 0001. A feedback item reaches one agent once

## Context

Several processes take feedback from one session: a background `pairtty feedback --wait`, the MCP server's `await_feedback`, and a second agent sharing the pane. `takeFeedback` guards the cursor with `cursor.lock`, created with O_EXCL. A waiter that finds the lock older than two seconds (`STALE_LOCK_MS`) removes it, and the holder removes the lock path in its `finally`, whoever's lock is there by then.

TLC finds the counterexample in `Age.cfg`: consumer 1 takes the lock and reads the cursor and the new lines, then stalls for two seconds before writing the cursor. Consumer 2 sees the lock is old, removes it, takes it, reads the same cursor and the same lines, and both hand the same item to their agents. The same happens without a stall when a holder dies and two waiters both see its lock as stale: the second removal deletes the lock the first waiter just took.

## Decision

Draft. The fix and its tests come in the following commits.

## Rejected designs

`Age.cfg` (today's code) violates `AtMostOnce`.

## Model and code

To be filled in when the record is accepted.

## Consequences

To be filled in when the record is accepted.
