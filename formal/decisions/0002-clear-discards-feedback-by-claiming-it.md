---
id: 0002
title: Clearing a session claims its pending feedback instead of deleting the log under a consumer
status: proposed
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/store.ts
checks:
  - tlc tla/FeedbackClear/FeedbackClear.tla tla/FeedbackClear/DeleteLoses.cfg violates NoLoss
  - tlc tla/FeedbackClear/FeedbackClear.tla tla/FeedbackClear/DeleteThrows.cfg violates NoFailure
  - tlc tla/FeedbackClear/FeedbackClear.tla tla/FeedbackClear/Discard.cfg holds TypeOK AtMostOnce NoLoss NoFailure
---

# 0002. Clearing a session claims its pending feedback

## Context

Record 0001 left `clearSession` against a concurrent consumer open. `clearSession` removes `feedback.jsonl` and then `claims/`, and a new log starts at offset 0. A consumer between reading the log and linking its claim does not see that.

TLC finds two counterexamples in `DeleteLoses.cfg` and `DeleteThrows.cfg`:

- 8 states: the viewer sends item 1, a consumer reads it, the clear removes the log, the viewer sends item 2 into a new log, the clear removes `claims/`, and the consumer recreates `claims/` and links `claims/0` ending after item 1. Item 2 now lies before the last claim's end and no take returns it.
- 7 states: the clear removes `claims/` between the consumer's `mkdirSync` and its `linkSync`, and `takeFeedback` throws ENOENT to `pairtty feedback` or `await_feedback`.

## Decision

Draft. The fix and its tests come in the following commits.

## Rejected designs

`DeleteLoses.cfg` and `DeleteThrows.cfg` model the code before this record.

## Model and code

To be filled in when the record is accepted.

## Consequences

To be filled in when the record is accepted.
