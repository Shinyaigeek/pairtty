# The README does not hold the conformance table

ADR 0057 put a table of the OpenUI fixture results in the README, and `bun run conformance` failed in CI when the table differed from the run. The table did not describe pairtty. Its first sentence said that `pairtty view` is not a conforming client. Level 1 measures `@openuidev/lang-core`, upstream's parser, on fixtures that hold only cases that parser passes, and level 2 measures a test host the binary does not hold. ADR 0064 cut the README to what a reader needs to start, and 20 lines about a parser and a test host are not that. The section is gone, and so is its site page, `docs/conformance`. The one fact a reader needs is a line under Limits: pairtty is not a conforming OpenUI client, because it has its own components.

`packages/conformance` and the CI step stay. `gate.test.ts` holds pairtty's own `check` to the fixtures, and the level 1 run fails when a lang-core update breaks a case. `bun run conformance` still prints the table and exits with the result of the run. It no longer reads the README, and the `--write` flag is gone.

## Consequences

- No current document states the fixture counts. `bun run conformance` prints them.
- ADR 0057's choice to generate the README table, and the note in ADR 0064 that `scripts/conformance.ts` reads the README, no longer hold. The rest of ADR 0057 does.
- A link to `README.md#openui-conformance` no longer lands on a heading.
