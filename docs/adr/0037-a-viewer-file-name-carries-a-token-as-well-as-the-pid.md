# A viewer's file name carries a token as well as its pid

ADR 0015 gave each viewer its own file, `viewers/<pid>.json`, and let the next reader remove a file whose pid is dead. A reader removes the file by name after it finds the pid dead. If a new viewer got the same pid and wrote `<pid>.json` in between, the reader removed the new viewer's file. The new viewer then ran unlisted until it switched session: `pairtty show` opened a second pane for its session, and `pairtty prune` could remove the session it showed. Each viewer now writes `viewers/<pid>-<token>.json`, with a token it picks once at start, so no two processes write one name and a reader can only remove the file of the viewer that died. Readers still take the pid from the file's contents, so files an older pairtty wrote keep working. `formal/decisions/0005-a-viewer-owns-a-registry-file-no-other-process-writes.md` holds the model and the tests.

## Consequences

- A killed viewer's file is no longer overwritten when a later viewer gets its pid. It stays listed, with the dead viewer's session, while that pid is alive, as a file whose pid another program took always did. Readers that run before the pid is reused remove it.
