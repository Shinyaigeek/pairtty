# Saving a doc survives a clear running beside it

`saveDoc` makes `docs/`, writes the doc to a temporary file there and renames it over `docs/<id>.json`, so the viewer never loads part of a doc. A clear (`pairtty clear`, `clear_ui`) removes `docs/` with everything in it. When it ran between those steps, the write or the rename threw ENOENT, and `pairtty show` or `render_ui` failed although its program was valid. `saveDoc` now makes `docs/` again and writes the doc again when it gets ENOENT. The show then lands after the clear, as if it had started a moment later. `formal/decisions/0007-docs-in-a-session.md` holds the model and the tests.

## Consequences

- A replace that loaded its doc before the clear also writes it back after the clear, as it did before this change. The record keeps this as an open hole.
- A file system that keeps answering ENOENT after `mkdirSync` succeeds would keep `saveDoc` looping. Nothing but a clear removes `docs/` while a session lives.
