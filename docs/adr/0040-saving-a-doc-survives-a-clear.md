# Saving a doc survives a clear running beside it, and doc ids sort in the order they were made

`saveDoc` makes `docs/`, writes the doc to a temporary file there and renames it over `docs/<id>.json`, so the viewer never loads part of a doc. A clear (`pairtty clear`, `clear_ui`) removes `docs/` with everything in it. When it ran between those steps, the write or the rename threw ENOENT, and `pairtty show` or `render_ui` failed although its program was valid. `saveDoc` now makes `docs/` again and writes the doc again when it gets ENOENT. The show then lands after the clear, as if it had started a moment later. `formal/decisions/0007-docs-in-a-session.md` holds the model and the tests.

The viewer shows the last id `listDocs` returns as the newest doc. `newDocId` puts the millisecond first and a per-process counter after it, so within one millisecond the counter decides. The counter had no fixed width: the 37th id a process made was `…-10…`, which sorts before the 36th, `…-z…`. The counter is now six base36 digits wide.

## Consequences

- A replace that loaded its doc before the clear also writes it back after the clear, as it did before this change. The record keeps this as an open hole.
- A file system that keeps answering ENOENT after `mkdirSync` succeeds would keep `saveDoc` looping. Nothing but a clear removes `docs/` while a session lives.
- Two processes showing a doc in the same millisecond still sort at random, because each has its own counter. This holds even when one show finished before the other began within that millisecond.
- Ids made from now on are four or five characters longer. Ids already stored keep their names and still sort by their millisecond.
