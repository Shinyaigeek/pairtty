---
id: 0007
title: A doc is written whole under its id, a replace keeps its id and createdAt, and a show beside a clear does not fail
status: proposed
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/store.ts
  - packages/cli/src/show.ts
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
---

# 0007. Docs in a session

## Context

`pairtty show` and the MCP server's `render_ui` store each doc as `docs/<id>.json` with `saveDoc`. A replace (`--replace`, `replace`) first loads the doc with `docToReplace`, then saves it under the same id and `createdAt`. The viewer lists `docs/` with `listDocs`, shows the last id as the newest, and reloads the doc on screen with `loadDoc` whenever `docs/` changes. `pairtty clear` and `clear_ui` remove `docs/` with `rmSync`.

`saveDoc` writes a temporary file in `docs/` and renames it over the doc. TLC finds, in `Rename.cfg`, a show that fails in 4 states: the show makes `docs/`, a clear removes it, and the write of the temporary file throws ENOENT out of `pairtty show` or `render_ui`. The same happens when the clear removes the temporary file before the rename.

Two processes racing on one directory, one saving through a temporary file and a rename and one running `rmSync(recursive)`, gave ENOENT to the saver in 39,500 of 86,851 saves over three seconds. The `rmSync` never threw in 526,284 calls.

## Decision

Proposed: `saveDoc` makes `docs/` again and rewrites the temporary file when the write or the rename finds it gone. The rename stays, so a reader never sees part of a doc.

| Property       | Where it is guaranteed                                               | Result                          |
| -------------- | -------------------------------------------------------------------- | ------------------------------- |
| `NoTornRead`   | `atomicWrite`: a temporary file, then `rename(2)` over the doc       | Holds                           |
| `NoFailure`    | `saveDoc` retries on ENOENT                                          | Holds; today's code violates it |
| `ClearIsFinal` | Nothing: a replace that loaded its doc before a clear writes it back | Violates; open                  |

## Rejected designs

- **Writing the doc in place** (`InPlace.cfg`) violates `NoTornRead` in 4 states: a show begins writing `docs/<id>.json`, and the viewer's refresh loads the half-written file.
- **Today's `saveDoc`** (`Rename.cfg`) violates `NoFailure`. The trace is under Context.

`RetryResurrects.cfg` violates `ClearIsFinal` in 6 states: a replace loads d1, a clear removes `docs/`, and the replace makes `docs/` and renames d1 back in. Today's code does the same.

## Model and code

To be filled in when the record is accepted.

## Consequences

To be filled in when the record is accepted.
