# Entry points take their process as arguments, and e2e line coverage is measured

`bun test --coverage` counts only the files a test imports. The CLI entry, the MCP server, the viewer entry and the updater were imported by no unit test, so the reported 92.6% line coverage left them out, and nothing said which source lines the e2e suite reached, because the product runs there in subprocesses.

The entry points now take what they used to read from the process. `cli.command.ts` exports `main(argv)`, `runMcp` takes its input stream and its writer, and `runUpdate` takes the host (platform, architecture, main module, executable path). Each defaults to the real process, so production behaviour is unchanged, and a unit test calls them with a temp `PAIRTTY_HOME`, a stubbed `process.exit` and a local HTTP server. `spawnPrune` passes `env: process.env` to `Bun.spawn`, because Bun hands a child the environment the process started with, not later edits to `process.env`. Without it a test that set a temp `PAIRTTY_HOME` pruned the developer's real home. The scripts that did their work at import time (`build.ts`, `make-png.ts`, `screenshots.ts`) now do it under `import.meta.main` and export their pure parts.

`bun run e2e:coverage` measures the e2e suite. It points `PAIRTTY_BIN` at a launcher that runs each invocation of the CLI inside `bun test --coverage`, writes one lcov file per process, and merges them into a table for `packages/*/src`. It is a diagnostic and not a gate. Ten tests fail under it that pass in the normal suite: the eight that need a compiled binary, one that needs the viewer's own uncaught-exception handler, and one wait that times out. A viewer that `show` opens in a pane is not measured.

## Considered options

- Mock `process.stdin` and `process.stdout` for the CLI and MCP entries, as the viewer test does. An argument is visible in the signature and cannot leak into the next test file, so mocking is kept for the viewer, where Ink needs real stream objects.
- Add a coverage threshold to `bunfig.toml`. The threshold would cover unit tests only and fail on any new file with a line that needs a terminal. The numbers are in the pull request instead.

## Consequences

- Unit line coverage is 99.2% with the entry points counted. E2E line coverage of `packages/*/src` is 97.3%.
- Writing the e2e tests for `Flow` found a crash: a self-loop sinks its node one layer per pass in `layering`. ADR 0045 fixes it in its own pull request, with its own tests.
