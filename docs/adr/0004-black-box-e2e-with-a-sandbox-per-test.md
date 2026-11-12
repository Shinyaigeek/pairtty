# Black-box e2e with a sandbox per test

`scripts/e2e.ts` was one 347-line scenario, so an early failure hid everything after it, and later checks depended on earlier ones. `packages/e2e` replaces it with `bun:test` files that drive only the real CLI, the MCP server and the viewer in tmux. Each test gets its own `PAIRTTY_HOME` and tmux server. The files that the README documents on disk, such as `feedback.jsonl`, count as public, so tests may read and write them.

`PAIRTTY_BIN` runs the same suite against the compiled binary, because the binary loads production React and a bundle while the source runs the development build.

## Consequences

A test for a known bug that is not fixed yet uses `test.failing`, which turns red when the bug is fixed. A missing golden file fails `packages/ui/test/golden.test.ts` instead of being written, because writing it had hidden a wrong path during the package split.
