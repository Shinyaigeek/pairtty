# Contributing

Thanks for helping with pairtty. Issues and pull requests are welcome.

## Set up

Requires Bun 1.4.5 or newer and tmux for the e2e suite.

```sh
bun install
bun run test          # unit tests, golden renders, package boundaries
bun run e2e           # the real CLI, MCP server and viewer, in private tmux servers
bun run typecheck
bun run lint
bun run fmt
```

The [Development](README.md#development) section of the README explains each script and how the packages depend on each other.

## Send a change

1. Branch from `main`. `main` is protected, so every change lands through a pull request.
2. Keep the pull request to one change. A fix and an unrelated cleanup go in two pull requests.
3. If the change touches code, add an ADR in `docs/adr`. [docs/adr/README.md](docs/adr/README.md) has the template. One paragraph is often enough.
4. Write a comment only for a reason the code cannot show: a constraint from outside the code, or a trap that looks like a bug but is deliberate. Say everything else with names, types and tests ([ADR 0042](docs/adr/0042-a-comment-holds-only-a-reason-the-code-cannot-show.md)).
5. Name a new source file after its role (`x.model.ts`, `x.repository.ts`, `x.view.tsx`, `x.usecase.ts`, `x.command.ts`). `bun run lint` fails on an import against the direction in the README's [Roles](README.md#roles) table, and its message names the fix.
6. If the change is visible to users, add a CHANGELOG entry under `Unreleased` in [CHANGELOG.md](CHANGELOG.md).
7. If the change alters what a component draws, run `bun run golden` and commit the updated files under `packages/ui/test/golden`.
8. If the change adds, removes or bumps a dependency the binary bundles, run `bun run licenses` and commit the updated `THIRD_PARTY_LICENSES.md`. `bun run test` fails until you do.
9. Run `bun run lint`, `bun run fmt:check`, `bun run typecheck` and `bun run test` before you push. CI runs the same, plus the e2e suite against the compiled binary.

Pull requests are rebase-merged, so keep the history clean and write commit messages that say what changed and why.

## Release

1. Set the new version in every `package.json` and in `.claude-plugin/plugin.json`, run `bun install`, and move the `Unreleased` entries of [CHANGELOG.md](CHANGELOG.md) under the version. Merge that pull request.
2. Tag the merged commit `vX.Y.Z` and push the tag. The `Release` workflow builds the binaries, creates the GitHub Release and stages the four platform packages on npm.
3. Approve the four staged platform packages in the Staged Packages tab of your account settings on npmjs.com. The `npm` job waits up to 30 minutes for npm to serve them, then stages `pairtty`. If the job ran out of time, run the failed job again.
4. Approve the staged `pairtty` package.

The Homebrew tap follows the GitHub Release within the hour. [ADR 0053](docs/adr/0053-a-release-is-staged-on-npm-and-a-maintainer-approves-it.md) has the reasons.

## Report a bug

Open an issue with the pairtty version (`pairtty --version` or the commit), your OS and terminal, the OpenUI Lang program if one is involved, and what you expected to see.

## Add a component

[Adding a component](README.md#adding-a-component) in the README walks through it. One React component, one zod schema, one example in `examples/`, and the tests hold it to the rest of the contract.
