# A file name ends in its role, and roles import one way

Packages already import one way (ADR 0002), but inside a package nothing said which file may reach the file system, and files mixed kinds of work. `store.ts` held path building, file writes, a process walk and the types of four nouns. `config.ts` in the CLI held types, a file read and the parsing. The viewer's views imported the `State` type from the file whose reducer imports the views. The `Image` component opened PNG files while React rendered it. To find what touches the world, a reader had to read every file.

Every source file under `packages/{store,ui,viewer,cli}/src` now ends in one of five role suffixes, and a role imports only the roles in its row.

| Role       | Suffix           | Holds                                                                                                    | May import                             |
| ---------- | ---------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| model      | `.model.ts`      | types and pure functions                                                                                 | model                                  |
| repository | `.repository.ts` | the only code that touches the world: files, the environment, the network, child processes, the terminal | model, repository                      |
| view       | `.view.ts(x)`    | what is drawn: Ink components, frames, ANSI, text for the user                                           | model, view                            |
| usecase    | `.usecase.ts`    | one operation, or the logic of one actor                                                                 | model, repository, view, usecase       |
| command    | `.command.ts`    | a process entry point and its wiring                                                                     | every role; only a command imports one |

A model, a view and a usecase import no `node:fs`, `node:os`, `node:child_process`, `node:net` or `bun`, and use no `process` or `Bun` global. `node:path` is allowed, because it computes on strings. A noun with files of more than one role gets a directory (`doc/doc.model.ts`, `doc/doc.repository.ts`), and a noun with one file stays flat. `packages/ui/src/{components,text,ink}` stay as they are.

oxlint enforces the direction, in `overrides` of `.oxlintrc.json` keyed by the suffix of the importing file. `no-restricted-imports` with a regex on the specifier catches relative imports, package subpaths, type-only imports and `import()`, so a package's `exports` keep the suffix in the subpath (`@pairtty/store/doc/doc.repository`). `no-restricted-globals` catches `process` and `Bun`. Each message names the fix. oxlint is the linter the repository already runs (ADR 0010), so the rule needs no new tool and an editor shows it while typing. `test/boundaries.test.ts` checks the two things oxlint cannot express. Every source file has a role suffix. And the config fires: the test writes one fixture per pair of roles and per use of the world, runs oxlint with the repository's config, and compares what it reports with the table above, so an override that is deleted or loosened fails a test.

## What the direction moved

- `store.ts` became `session/`, `doc/` and `feedback/` (a model and a repository each), `viewers.repository.ts` and `home.repository.ts`. `prune.ts` became the plan (model), the file work (repository) and `prune()` (usecase).
- The viewer's state became `state/state.model.ts` and the reducer `state/state.usecase.ts`. Terminal writes, the clipboard and the terminal queries became `terminal.repository.ts`, and `tui.command.ts` keeps the loop.
- The UI reads image files only in `image.repository.ts`. `Image` gets it as `files` in the render options and in the context of its `check`, the viewer carries it in `State.files`, and kitty's `transmit` takes the base64 data instead of a path. `renderDoc` requires `baseDir` and `files` instead of defaulting to `process.cwd()`.
- In the CLI, reading and TOML-parsing the config file is a repository, the types and the zod shape are a model, and `loadConfig` is a usecase. `show` has a model, a view (the lines for the user), a repository (starting the daily prune) and a usecase.

## Exemptions

- `packages/ui/src/ink/native.tsx`, `devtools-stub.ts` and `string-width.ts` carry no role. `tsconfig.json` `paths` points the packages `react-native`, `react-devtools-core` and `string-width` at them, so they are stand-ins for other packages, not parts of pairtty's design. The test reads the list from `tsconfig.json`.
- `packages/e2e/src/harness.ts` carries no role. The e2e package is a test suite that imports no other package.
- `Progress` measures its labels through the `string-width` shim, which calls `Bun.stringWidth`. That call is pure; the `Bun` global is banned in a view because the lint cannot tell `Bun.stringWidth` from `Bun.spawn`.
- `runUpdate` stays whole in `update.repository.ts`. It mixes fetches, a checksum and a file rename with the decisions between them (ADR 0025), and splitting it into a usecase over a repository would have rewritten the update path in a change that must not alter behavior.
- A clock read is not linted. `prune()` and `showSource()` read the time in a usecase.
- `palette.model.ts` holds `PALETTE`, which `setTheme` rewrites once per viewer (ADR 0027). It touches nothing outside the process, so it counts as a model.

## Considered options

- **Folders per layer** (`models/`, `repositories/`). The parts of one noun would then sit in several folders, and an import would not show the role of its target without the folder in the path. A suffix puts the role in every file name and every import line.
- **A test that parses imports**, like the package direction test. It would work, but it reports at test time with no editor feedback, and it would be a second import parser to keep. The test keeps only what the linter cannot do.
- **dependency-cruiser or eslint-plugin-boundaries**. Either is a second tool and config for a rule that two built-in oxlint rules express.
- **Fewer roles** (pure and impure only). It would not have stopped the views from importing the reducer, which is the cycle the viewer had.
- **Injecting the world everywhere**, so that a usecase takes its repositories as arguments. Only views needed it, because a view cannot import a repository. A usecase imports the repository it calls.

## Consequences

- A package subpath changed for every importer: `@pairtty/store/store` is now one of `@pairtty/store/session/session.repository`, `doc/doc.repository`, `feedback/feedback.repository` and so on. No old path is kept.
- A new file needs a role before it can be committed, and a file that grows a second kind of work fails the lint when it adds the import, which is the moment to split it.
- A component that needs a new kind of world access adds it to `RenderOpts`, with the reading done in a repository.
