---
id: 0007
title: A doc is written whole and listed in the order it was shown, a replace keeps its id and createdAt, and a show beside a clear does not fail
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/doc/doc.repository.ts
  - packages/store/src/session/session.repository.ts
  - packages/store/src/home.repository.ts
  - packages/cli/src/show/show.usecase.ts
  - packages/cli/src/show/stream.usecase.ts
checks:
  - tlc tla/DocStore/DocStore.tla tla/DocStore/InPlace.cfg violates NoTornRead
  - tlc tla/DocStore/DocStore.tla tla/DocStore/RenameHolds.cfg holds TypeOK NoTornRead
  - tlc tla/DocStore/DocStore.tla tla/DocStore/Rename.cfg violates NoFailure
  - tlc tla/DocStore/DocStore.tla tla/DocStore/Retry.cfg holds TypeOK NoTornRead NoFailure
  - tlc tla/DocStore/DocStore.tla tla/DocStore/RetryResurrects.cfg violates ClearIsFinal
  - quint test quint/DocSession/docSession.qnt docSession
  - quint verify quint/DocSession/docSession.qnt docSession holds NewestLast ReplaceKeepsIdentity ReplaceNeverAdds RefusesMissing ClearRemovesAll
  - quint run quint/DocSession/docSession.qnt docSession holds NewestLast ReplaceKeepsIdentity ReplaceNeverAdds RefusesMissing ClearRemovesAll
  - bun packages/cli/test/docs.conformance.test.ts :: show, replace and clear keep docs as the DocSession spec does
  - bun packages/cli/test/docs.conformance.test.ts :: ClearIsFinal is open: a replace that loaded its doc before a clear writes the doc back after it
  - bun packages/store/test/docs.test.ts :: NoFailure holds: a show whose docs/ a clear removed before it wrote the doc does not throw
  - bun packages/store/test/docs.test.ts :: NoFailure holds: a show whose temporary file a clear removed before the rename does not throw
  - bun packages/store/test/docs.test.ts :: NoTornRead holds: a viewer loading a doc while another process rewrites it gets the old or the new version, never part of one
  - bun packages/store/test/docs.test.ts :: NewestLast holds: docs one process shows within one millisecond list in the order it showed them
---

# 0007. Docs in a session

## Context

`pairtty show` and the MCP server's `render_ui` store each doc as `docs/<id>.json` with `saveDoc`. A replace (`--replace`, `replace`) first loads the doc with `docToReplace`, then saves it under the same id and `createdAt`. The viewer lists `docs/` with `listDocs`, shows the last id as the newest, and reloads the doc on screen with `loadDoc` whenever `docs/` changes. `pairtty clear` and `clear_ui` remove `docs/` with `rmSync`.

`saveDoc` writes a temporary file in `docs/` and renames it over the doc. TLC finds, in `Rename.cfg`, a show that fails in 4 states: the show makes `docs/`, a clear removes it, and the write of the temporary file throws ENOENT out of `pairtty show` or `render_ui`. The same happens when the clear removes the temporary file before the rename.

Two processes racing on one directory, one saving through a temporary file and a rename and one running `rmSync(recursive)`, gave ENOENT to the saver in 39,500 of 86,851 saves over three seconds. The `rmSync` never threw in 526,284 calls, so the model removes `docs/` in one step and does not model a clear that fails.

`docs.test.ts` drives both orders through the real `saveDoc`, running `clearSession` inside its write of the temporary file and inside its rename. On the code before the fix, both threw ENOENT.

`newDocId` puts the millisecond first and a per-process counter after it. The counter had no fixed width, so the 37th id a process made, `…-10…`, sorted before the 36th, `…-z…`. With `Date.now` held still, 1300 ids from one process did not come back from a sort in the order they were made.

## Decision

`saveDoc` makes `docs/` again and writes the doc again when the write or the rename gets ENOENT (ADR 0040). The rename stays, so a reader never sees part of a doc. `newDocId`'s counter is six base36 digits wide.

| Property               | Where it is guaranteed                                                        | Result                               |
| ---------------------- | ----------------------------------------------------------------------------- | ------------------------------------ |
| `NoTornRead`           | `atomicWrite`: a temporary file, then `rename(2)` over the doc                | Holds                                |
| `NoFailure`            | `saveDoc` retries on ENOENT                                                   | Holds                                |
| `NewestLast`           | `newDocId`: the millisecond, then a fixed-width counter; `listDocs` sorts     | Holds within one process; see below  |
| `ReplaceKeepsIdentity` | `showSource` takes `id` and `createdAt` from the doc `docToReplace` loaded    | Holds                                |
| `ReplaceNeverAdds`     | `docToReplace` refuses an id with no doc; a replace saves under the loaded id | Holds between whole calls; see below |
| `RefusesMissing`       | `docToReplace`: `loadDoc` returns null, or a doc whose `id` differs           | Holds                                |
| `ClearRemovesAll`      | `clearSession`: `rmSync(ch.docs, { recursive: true })`                        | Holds between whole calls            |
| `ClearIsFinal`         | Nothing: a replace that loaded its doc before a clear writes it back          | Violates; open                       |

Two processes that each show a doc in the same millisecond sort at random, because each has its own counter and a random suffix. This holds even when one show finished before the other began within that millisecond.

## Rejected designs

- **Writing the doc in place** (`InPlace.cfg`) violates `NoTornRead` in 4 states: a show begins writing `docs/<id>.json`, and the viewer's refresh loads the half-written file. With `saveDoc` changed to write in place, the `NoTornRead` test failed in three runs out of three. The reader got valid JSON that was half the old doc and half the new one, not only unreadable files, because both versions had the same length.
- **`saveDoc` before this record** (`Rename.cfg`) violates `NoFailure`. The trace is under Context.

## Model and code

`tla/DocStore` models the syscalls of two calls at once, a replace of d1 and a show of d2, against a clear and the viewer's reads.

| Model action | Code                                                                                  |
| ------------ | ------------------------------------------------------------------------------------- |
| `Check`      | `docToReplace`: `loadDoc(ch, id)`                                                     |
| `Mkdir`      | `mkdirSync(ch.docs, { recursive: true })` in `saveDoc`                                |
| `Write`      | `writeFileSync(tmp)` in `atomicWrite`; for `"inplace"`, the start of a write in place |
| `Finish`     | `renameSync(tmp, docs/<id>.json)`; for `"inplace"`, the end of the write              |
| `Enoent`     | ENOENT from either: `"rename"` throws, `"retry"` goes back to `Mkdir`                 |
| `Clear`      | `rmSync(ch.docs, { recursive: true, force: true })` in `clearSession`                 |
| `Read`       | `loadDoc` in the viewer's `refresh` and `reloadShown`                                 |

The model leaves out `meta.json`, which `saveDoc` writes before the doc, in the session directory that a clear does not remove. It leaves out the viewer's own `mkdirSync(ch.docs)` in `watchDocs`, which only makes `docs/` exist sooner. It leaves out `pairtty prune`.

`quint/DocSession` is written at the granularity of whole calls: `show` is `showSource`, `replace` is `docToReplace` and, when it finds the doc, `showSource` with it, `clear` is `clearSession`, and `list` is `listDocs`. Docs are numbered in the order they were shown, and each holds its title and the show that created it. Its conformance test replays 200 traces of 15 steps through the real functions, and after each step compares every doc `listDocs` returns, in order, with its title and `createdAt`, and whether the replace was refused.

Reverting each rule in `show.usecase.ts` line by line fails the conformance test: a replace that takes a new id, a replace that takes a new `createdAt`, and a `docToReplace` that does not refuse a missing id. The fixed-width counter is not reached by the conformance test, which never makes 37 ids in one millisecond; the `NewestLast` test guards it.

Before the fix, the two `NoFailure` tests threw ENOENT, and the `NewestLast` test failed at the 36th id. The `NoTornRead` test, the conformance test and the `ClearIsFinal` test passed: they tie rules the code already kept, and the open hole.

## Consequences

- A show or a replace that runs beside a clear lands after it, as if it had started a moment later.
- Open hole, `ClearIsFinal`: a replace that loaded its doc before a clear writes it back after the clear. The user cleared the session and still sees the doc the agent redrew. The `ClearIsFinal` test pins today's behavior and fails once the hole is closed. Closing it needs a write that succeeds only while the old doc is there, such as `renameat2` with `RENAME_EXCHANGE`, which Node does not offer. It needs two processes of one agent, such as `pairtty clear` in a shell while `render_ui` redraws, so it is left open.
- `NewestLast` across processes holds only to the millisecond. Ids also follow the clock, so a clock set back makes a newer doc sort before older ones.
- Revisit `NoFailure` if a clear starts to remove the session directory or `meta.json`'s directory, or if `rmSync` starts to throw when a file appears in `docs/` while it runs.
