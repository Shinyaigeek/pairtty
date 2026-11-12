# oxlint and oxfmt with a 160-column width

The workspace had no linter or formatter, only `tsc` and the boundaries test. Bun 1.3 has no built-in lint or format command, so the workspace uses oxlint and oxfmt, pinned to exact versions. Both run in milliseconds, need no plugin setup for TypeScript and JSX, and CI runs `bun run lint` and `bun run fmt:check` before the type check. `oxlint --deny-warnings` makes every warning fail, so the code base stays at zero warnings.

`no-control-regex` is off. pairtty parses and strips terminal escape sequences, so control characters in a regex are the point, not a mistake, and the rule fired only on those regexes.

oxfmt uses `printWidth: 160`. The code was written in long lines. At the default of 100, formatting rewrote about 2,700 lines. At 160, it rewrote about 600. Markdown is formatted too. oxfmt pads every table column, so a table's whole block changes in a diff when one cell grows wider. The golden renders under `packages/ui/test/golden` are not formatted either, because they are expected output.

## Considered options

Biome does lint and format in one tool, but the request was for Bun's own tooling or oxc, and Bun has none.

## Consequences

Run `bun run fmt` before pushing, or CI fails on `fmt:check`. To turn a rule off, edit `.oxlintrc.json` and say why in an ADR.
