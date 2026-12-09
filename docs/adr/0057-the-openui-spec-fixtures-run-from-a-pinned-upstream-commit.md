# The OpenUI spec fixtures run from a pinned upstream commit, and the README table is generated from the run

The OpenUI spec says a client claims conformance by passing `spec/fixtures/<version>/` (language.md, Appendix B). pairtty's README said it draws OpenUI Lang, but nothing in the repository ran those fixtures, so the claim had no number behind it. `packages/conformance` now runs them. `fixtures.repository.ts` holds one upstream commit, fetches `spec/fixtures/1.0` of `thesysdev/openui` at that commit into `node_modules/.cache`, and hands the cases to the tests. The fetch builds the tree beside the cache and renames it into place, so a fetch that stopped halfway is fetched again, and it runs git without the `GIT_*` variables, which a git hook sets and which would point the commands at the caller's repository. `test/program.test.ts` is the level 1 check: a port of upstream's `lang-core/src/__tests__/conformance.test.ts` to `bun:test`, which builds the canonical result for each case and compares it by the rules in the fixtures' README. `bun run conformance` runs the package, prints a table of passes for each area, and fails when a case fails or when the table between the `conformance` markers in the README differs from the run. CI runs it after the unit tests.

The first run was on `@openuidev/lang-core` 1.2.0, the version pairtty shipped in 0.1.2. All 59 cases passed, so the update to 1.3.0 in ADR 0058 fixes no conformance failure. The runner was checked against a copy of the fixtures with `incomplete` flipped in every `expected.json`: the 58 program cases failed, and the one validation case, which has no `expected.json`, passed.

pairtty has no parser or evaluator, so level 1 measures lang-core, and the README says so next to the table. The column still earns its place: it fails when a lang-core update breaks the spec, and it is the base for level 2, where the fixtures replay clicks and typing against a rendered program.

## Considered options

- **Copy the fixtures into the repository.** The run would need no network. A reader would then have to compare 59 folders with upstream to know they were not edited, and the copy would need a sync script. A commit hash in one constant is checked by git when it fetches.
- **Run the suite inside `bun run test`.** The unit tests run offline today. The first conformance run needs `git` and the network, so it is its own script, as the e2e suite is.
- **Write the README table by hand.** A hand-written number goes stale on the next upstream bump. `bun run conformance --write` rewrites the block, and the check in CI fails until it is committed.

## Consequences

`OPENUI_FIXTURES=<dir>` points the run at another fixture folder, the same variable upstream's runners read. Moving to newer fixtures is a change to `COMMIT`, then `bun run conformance --write`.
