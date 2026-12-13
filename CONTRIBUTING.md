# Contributing

Issues and pull requests are welcome.

## Set up

Requires Bun 1.4.5 or newer, and tmux for the e2e suite.

```sh
bun install
bun run test          # unit tests, golden renders, package boundaries
bun run e2e           # the real CLI, MCP server and viewer, in private tmux servers
bun run typecheck
bun run lint
bun run fmt
```

## Send a change

- Branch from `main` and open a pull request. One change for each pull request.
- A change to code adds an ADR in `docs/adr`. [docs/adr/README.md](docs/adr/README.md) has the template.
- A change users can see adds an entry under `Unreleased` in [CHANGELOG.md](CHANGELOG.md).
- A change to what a component draws needs `bun run golden`, and a change to the bundled dependencies needs `bun run licenses`.
- Name a source file after its role (`x.model.ts`, `x.repository.ts`, `x.view.tsx`, `x.usecase.ts`, `x.command.ts`). `bun run lint` names the fix for an import against the roles ([ADR 0043](docs/adr/0043-a-file-name-ends-in-its-role-and-roles-import-one-way.md)).
- Write a comment only for a reason the code cannot show ([ADR 0042](docs/adr/0042-a-comment-holds-only-a-reason-the-code-cannot-show.md)).
- Run `bun run lint`, `bun run fmt:check`, `bun run typecheck` and `bun run test` before you push.

Pull requests are rebase-merged.

## Add a component

Copy `packages/ui/src/components/progress.view.tsx`. A component is one react-lang `defineComponent` with a zod schema and an Ink renderer, wrapped in `pairtty()`. Add it to `COMPONENTS` in `packages/ui/src/registry.view.tsx`, use it in a file in `examples/`, and run `bun run golden`. The tests hold it to the rest.

## Release

1. Set the new version in every `package.json` and in `.claude-plugin/plugin.json`, run `bun install`, and move the `Unreleased` entries of [CHANGELOG.md](CHANGELOG.md) under the version. Merge that pull request.
2. Tag the merged commit `vX.Y.Z` and push the tag. The `Release` workflow builds the binaries, creates the GitHub Release and stages the four platform packages on npm.
3. Approve the four staged platform packages in the Staged Packages tab on npmjs.com. The `npm` job waits up to 30 minutes, then stages `pairtty`. If it ran out of time, run the failed job again.
4. Approve the staged `pairtty` package.

The Homebrew tap follows the GitHub Release within the hour.

## Report a bug

Open an issue with the pairtty version (`pairtty --version`), your OS and terminal, the program if one is involved, and what you expected to see.
