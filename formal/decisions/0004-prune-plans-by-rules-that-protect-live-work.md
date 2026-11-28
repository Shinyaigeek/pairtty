---
id: 0004
title: A prune plan never touches a viewed session, never removes a running agent's or the caller's unread session whole, and removes only docs older than the cutoff
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/prune/prune.repository.ts
checks:
  - quint test quint/PrunePlan/prunePlan.qnt prunePlan
  - quint verify quint/PrunePlan/prunePlan.qnt prunePlan holds ViewedUntouched RunningClaudeKept CallerWithUnreadKept UnreadDocKept OnlyOld WellFormed IdleGoes
  - bun packages/store/test/prune.conformance.test.ts :: planPrune removes what the PrunePlan spec removes
---

# 0004. The rules a prune plan keeps

## Context

`planPrune` decides what `pairtty prune` removes, from a listing of every session and a context: the time, the age past which a file is idle, the caller's session, the sessions live viewers show, and which pids still run. It is a pure function, so its rules can be checked over every input of a bounded size. Record 0003 covers what happens when the plan is carried out under live writers; this record covers the plan itself.

The rules were written in `docs/adr` and in the unit tests of `prune.test.ts`, each for one example. `prunePlan.qnt` states them for every listing of two sessions, one named `here` and one named `claude-1`, each with up to two docs, and every context. Times are abstract: a file is older than the cutoff, or it is at the cutoff, which counts as not older. No hole was found. The code keeps every rule.

## Decision

| Property               | What the user can rely on                                                                                           | Result |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- | ------ |
| `ViewedUntouched`      | A session a live viewer shows is never touched                                                                      | Holds  |
| `RunningClaudeKept`    | A `claude-<pid>` session whose process runs is never removed whole                                                  | Holds  |
| `CallerWithUnreadKept` | The caller's session is never removed whole while it has feedback its agent has not taken                           | Holds  |
| `UnreadDocKept`        | A doc that feedback not yet taken refers to goes only with its whole session                                        | Holds  |
| `OnlyOld`              | Only docs older than the cutoff go, and a session goes whole only when nothing in it is newer                       | Holds  |
| `WellFormed`           | A whole removal names every doc, a partial one names at least one, and a session appears at most once               | Holds  |
| `IdleGoes`             | An idle session that no rule protects goes whole, and an old doc that no rule protects goes, so a prune frees space | Holds  |

`quint verify` explores all 62,424 states of the spec. The `run …Test` scenarios repeat the examples of `prune.test.ts`.

## Rejected designs

None. This record writes down rules the code already keeps.

## Model and code

| Spec                        | Code                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------- |
| `listings`                  | the `SessionListing[]` argument; `feedbackOrMeta` is `feedbackOrMetaMs`, `unread` is `unreadFeedbackDocs` |
| `viewed`, `alive`, `caller` | `ctx.viewedSessions`, `ctx.alive`, `ctx.callerSession`                                                    |
| `CUTOFF`, time 0 and time 1 | `ctx.now - ctx.olderThanMs`; the test maps time 0 to a day before it and time 1 to the cutoff itself      |
| `plan`                      | the `Removal[]` it returns, compared as sets                                                              |
| `relist`, `recontext`       | a new call with one session's listing, or the context, changed                                            |

The conformance test replays 300 traces of 20 steps from a fixed seed and calls the real `planPrune` in every state. Each of these changes to `planPrune` makes it fail: dropping the viewer check, treating every `claude-<pid>` as dead, ignoring the caller's unread feedback, letting any session's unread feedback protect it, comparing with `<=` instead of `<` for the session or for a doc, removing a doc that unread feedback refers to, removing a session whole without naming its docs, and returning a partial removal with no docs.

The spec leaves out these parts:

- Session names other than `here` and `claude-1`. A name such as `claude-12x` does not parse as a pid; that is covered by reading the regex, not by the spec.
- `feedbackOrMetaMs` of `null`. A listed session always has `meta.json`, so the code never passes it.
- How the listing is made (`listing`, `writtenByPairtty`) and how the plan is carried out (record 0003).

## Consequences

- A change to `planPrune` that breaks a rule fails the conformance test, and a change to a rule needs a change to the spec.
- The viewer set and the pids are read once, before the plan. A viewer that switches to a session after that does not protect it. Record 0003 notes this among what its model leaves out.
