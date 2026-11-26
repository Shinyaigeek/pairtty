---
id: 0003
title: A writer that finds its file or directory gone under a prune starts its call over instead of throwing
status: proposed
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/prune.ts
  - packages/store/src/store.ts
checks:
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/Throws.cfg violates NoFailure
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/ThrowsTake.cfg violates NoFailure
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/Retry.cfg holds TypeOK NoFailure DrawnDocKept
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/RetryReplace.cfg holds TypeOK NoFailure
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/ReplaceLost.cfg violates DrawnDocKept
  - tlc tla/PruneLive/PruneLive.tla tla/PruneLive/FeedbackLost.cfg violates NoLoss
---

# 0003. A writer under a prune starts over instead of throwing

## Context

`pairtty prune` plans to remove a session whole when every file in it is older than the cutoff. `removeOwnFiles` lists the session again just before, and gives up if anything in it is fresh. After that re-list it removes the listed docs, `feedback.jsonl`, `cursor`, `cursor.lock`, `meta.json` and `claims/`, then every `*.<pid>.<ms>.tmp` in `docs/` and in the session directory, then rmdirs both. Nothing stops another process from writing to the session after the re-list: an agent's `saveDoc`, the viewer's `appendFeedback`, or a consumer's take.

`PruneLive.tla` models one prune of an idle session against one call of each writer, one action per syscall.

- `Throws.cfg`, 12 states. The prune re-lists the idle session. The agent's `saveDoc` writes `meta.json` and the doc's tmp in `docs/`. The prune removes every tmp in `docs/`, and the agent's `renameSync` throws ENOENT out of `pairtty show`.
- `ThrowsTake.cfg`, 10 states. A consumer reads the log, makes `claims/` and writes its claim tmp. The prune removes `claims/`, and `linkSync` throws ENOENT out of `pairtty feedback` or `await_feedback`.

## Decision

Pending.

## Rejected designs

`Throws.cfg` and `ThrowsTake.cfg` model the code before this record.

## Model and code

Pending.

## Consequences

Pending.
