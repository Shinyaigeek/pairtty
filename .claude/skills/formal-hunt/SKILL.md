---
name: formal-hunt
description: Hunt for concurrency and state bugs in pairtty with TLA+ and Quint, then fix them with a decision record under formal/. Use when the user says "formal-hunt", "仕様で穴を探して", "TLA+ / Quint で検査して", "バグを潰して", when a change touches a file under ~/.pairtty that more than one process writes (feedback.jsonl, claims/, docs/, meta.json, viewers/), or before changing a file that `bun run formal which <path>` reports as governed.
---

# formal-hunt

One pass finds one hole, proves it with a model, reproduces it on the real code, fixes it, and leaves a record that CI keeps checking. `formal/README.md` is the reference for the record format and the check kinds. Read it first.

## Before starting

- Work in a worktree on a branch: `git worktree add ../pairtty-<topic> -b <branch> origin/main`. `main` is protected and lands through a pull request.
- `bun install`. `quint verify` needs Java 21 (Apalache). If `java -version` is older, set `FORMAL_JAVA_HOME` to a JDK 21.
- `FORMAL_JAVA_HOME=… bun run formal` and `bun run test` must be green before you add anything.

## Pick a target

pairtty has no database. Its shared state is files under `~/.pairtty/<session>/` and `~/.pairtty/viewers/`, written by separate processes: the viewer (`packages/viewer/src/tui.command.ts`), `pairtty show` and `pairtty feedback` (`packages/cli/src/cli.command.ts`), the MCP server (`packages/cli/src/mcp.command.ts`) and `pairtty prune`. All of them go through `packages/store/src`.

List the writers of one file. For the feedback log: `grep -rn "ch.feedback\|ch.claims" packages/store/src`. For each writer, write down which process calls it, what it reads first, and every syscall between that read and its write. A target is worth a pass when two processes can interleave, a process can be killed halfway (Ctrl-C, the agent's tool timeout, a closed terminal), or a call can be repeated.

Check what is already covered: `formal/INDEX.md`, the Consequences of each record (they name the holes left open), and `bun run formal which <file>` for each file you will touch. If a record governs it, extend or supersede that record instead of starting a new one.

## The pass

Each numbered step ends in a check. Do not start the next step until the check passes.

1. **Model today's code in TLA+** under `formal/tla/<Name>/`. One process per writer, one action per syscall that matters, plus a `Die` action where a process can be killed. Name the invariant after what the user would notice (`AtMostOnce`, `NoLoss`), not after the mechanism. Add `CHECK_DEADLOCK FALSE` to each cfg: a finished run is not a deadlock.
   Check: TLC finds a counterexample (`tlc … violates <Invariant>`). If it finds none, suspect the model before you trust the code: did you abstract the gap away?
2. **Add the candidate fixes as a constant** of the same spec (`Design = "age"`, `"claim"`), one cfg each. The fix you choose `holds`. Every alternative you tried and rejected stays as `violates` with its counterexample described in the record. A hole the fix does not close stays as `violates` too.
   Check: `bun run formal --only NNNN` shows every cfg as recorded.
3. **Write the record as `proposed`** from `formal/decisions/TEMPLATE.md`, run `bun run formal index`, and commit the model and record alone: `formal(NNNN): model …; today's code can …`.
4. **Reproduce the counterexample on the real code** as a `bun test` whose title starts with the invariant (`"AtMostOnce holds: …"`). Store calls are synchronous, so a second process cannot run between two syscalls of the first. Run it inside a hook instead: replace `node:fs` with `mock.module` before importing the store, and call the second consumer from the first one's `writeFileSync`. Take the real `fs` functions before mocking, because the mock replaces the test's own `node:fs` import too. `packages/store/test/feedback.claim.test.ts` is the example.
   Check: the test fails on today's code for the reason the model gave. If it passes, the model does not match the code. Go back to step 1.
5. **Fix the code.** Prefer one atomic filesystem operation that fails when another process got there first (`link(2)`, `rename(2)`, `open` with `wx`) over a read followed by a write. Do not break a lock by its age: an old lock can still have a live holder. Add an ADR in `docs/adr` that links the record.
   Check: the step 4 tests pass, and `bun run test`, `bun run typecheck`, `bun run lint` and `bun run fmt:check` are green. Commit: `fix(<area>): <what the user no longer sees>`.
6. **Write or extend the Quint spec** under `formal/quint/<Name>/` when the target is a state machine the store's callers walk call by call. Write it at that granularity, so each action is one store call a test can make. Add `run …Test` scenarios (quint only runs names ending in `Test`), and keep the state finite so `quint verify` can explore all of it. Avoid action names that are Quint builtins, such as `append`. Then write a conformance test that replays `quint run --mbt` traces against the real store with `packages/store/test/conformance/itf.ts`; `packages/store/test/feedback.conformance.test.ts` is the example. Keep test helpers inside the package that uses them: `test/boundaries.test.ts` fails on an import that leaves the package. Put a description of the step list in the compared object, so a failure says which trace and which steps.
   Check: revert the fix line by line and confirm a test fails for each reverted line. If a revert goes unnoticed, either the sampling does not reach that path, or the line is guarded only by the TLA+ model's interleavings; say which in the record.
7. **Accept the record.** Set `status: accepted`, list every check (tlc, quint, and each test by exact title), fill in the model-to-code table and what the model leaves out, and say which tests failed before the fix. Every claim about "before the fix" must come from a run you did: put the pre-fix `packages/store/src` back with the new tests in place and run them.
   Check: `FORMAL_JAVA_HOME=… bun run formal` and `bun run test` are green. Commit: `formal(NNNN): accepted; …`.

## Commits

One pass is usually four or five commits: model and record, then the fix (split by concern when the fix has more than one), then the Quint conformance (if any), then the record accepted. Each commit leaves `bun run test`, `bun run typecheck` and `bun run formal` green, so regenerate `formal/INDEX.md` in the same commit that adds or changes a record. `quint verify` writes `_apalache-out/` next to the spec; it is ignored, do not commit it.

## When you are done

Report each hole as the user would see it ("one comment reached two agents when a consumer stalled"), the counterexample length, the fix, and the record id. Report anything you found and did not fix as an open item, with the model that shows it if you wrote one.
