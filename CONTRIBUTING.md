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

[Scripts](#scripts) below explains each script, and [docs/internals.md](docs/internals.md#packages) how the packages depend on each other.

## Send a change

1. Branch from `main`. `main` is protected, so every change lands through a pull request.
2. Keep the pull request to one change. A fix and an unrelated cleanup go in two pull requests.
3. If the change touches code, add an ADR in `docs/adr`. [docs/adr/README.md](docs/adr/README.md) has the template. One paragraph is often enough.
4. Write a comment only for a reason the code cannot show: a constraint from outside the code, or a trap that looks like a bug but is deliberate. Say everything else with names, types and tests ([ADR 0042](docs/adr/0042-a-comment-holds-only-a-reason-the-code-cannot-show.md)).
5. Name a new source file after its role (`x.model.ts`, `x.repository.ts`, `x.view.tsx`, `x.usecase.ts`, `x.command.ts`). `bun run lint` fails on an import against the direction in the README's [Roles](docs/internals.md#roles) table, and its message names the fix.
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

## Scripts

```sh
bun run test                         # everything except e2e and conformance: lang errors, guide, seams, reducer, input parsing, text field, golden renders, package boundaries
bun run conformance                  # the OpenUI spec fixtures at a pinned upstream commit (needs git and the network once)
bun run golden                       # rewrite the golden renders after an intended rendering change
bun run screenshots                  # redraw the README images in docs/screenshots (needs tmux and dist/pairtty)
bun run e2e                          # the real CLI, MCP server and viewer, driven in private tmux servers (needs tmux)
PAIRTTY_BIN=$PWD/dist/pairtty bun run e2e   # the same suite against the compiled binary
bun run e2e:coverage                 # the e2e suite under a launcher that records which source lines it reaches
bun run herdr-kitty                  # kitty images inside a throwaway herdr session (needs herdr and dist/pairtty)
bun run bench                        # the numbers in docs/internals.md (run `bun run build` first)
bun run bench:stream                 # bytes painted per chunk of a stream, and the time from a chunk to the frame in tmux
bun run typecheck
bun run lint                         # oxlint; warnings fail it, and so does an import against the role direction in docs/internals.md
bun run fmt                          # oxfmt rewrites code and JSON in place (`bun run fmt:check` only checks, as CI does)
```

`bun test` on its own runs the unit tests, the e2e suite and the conformance suite, which fetches the fixtures.

To release, follow [Release](#release). `.github/workflows/release.yml` builds the four binaries on native runners, writes a `.sha256` file for each, installs each through `install.sh` and through the npm packages `scripts/npm-pack.ts` packs from it, renders a doc with each, then attaches the binaries and the npm tarballs to a GitHub Release. Pull requests that touch the workflow, `install.sh`, `scripts/build.ts`, the npm packaging or the plugin run the same builds without releasing. The `npm` job stages the packages through trusted publishing, and a maintainer approves each one on npmjs.com: `scripts/npm-publish.ts` stages the four platform packages, waits until npm serves them, and then stages `pairtty`. It skips a version that is already on npm and leaves a package npm has never seen to a hand publish, and the release job puts its files on a release that is already there, so a failed release run can be run again. The Homebrew tap rewrites its formula from the release's `.sha256` files within the hour, or right away on `workflow_dispatch` in that repository.

Every pull request that changes code adds an ADR. See [docs/adr](docs/adr/README.md).

## Adding a component

Write one react-lang `defineComponent` whose renderer is an Ink component, wrap it with `pairtty()` for the guide group and an example, and add it to `COMPONENTS` in `packages/ui/src/registry.view.tsx`. This is `Progress`:

```tsx
// packages/ui/src/components/progress.view.tsx
export const Progress = pairtty(
  defineComponent({
    name: "Progress",
    description: "Labelled progress bars, one per row, e.g. migration or rollout progress.",
    props: z.object({
      items: z
        .array(z.tuple([z.string(), z.number(), z.number().optional()]))
        .min(1)
        .describe("rows as [label, done, total?]; total defaults to 100"),
    }),
    component: function Progress({ props }) {
      const width = useWidth();
      const labelW = Math.min(Math.max(...props.items.map(([l]) => stringWidth(l))), Math.floor(width / 3));
      const barW = Math.max(1, width - labelW - 7);
      return (
        <Box flexDirection="column">
          {props.items.map(([label, done, total = 100], i) => {
            const frac = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
            const filled = Math.round(frac * barW);
            return (
              <Box key={i} gap={1}>
                <Box width={labelW} flexShrink={0}>
                  <Text color={color("muted")}>{truncate(label, labelW)}</Text>
                </Box>
                <Text>
                  <Text color={color(frac === 1 ? "green" : "accent")}>{"█".repeat(filled)}</Text>
                  <Text color={color("border")}>{"░".repeat(barW - filled)}</Text>
                </Text>
                <Text bold>{`${Math.round(frac * 100)}%`.padStart(4)}</Text>
              </Box>
            );
          })}
        </Box>
      );
    },
  }),
  { group: "charts", example: `root = Progress([["tables migrated", 2, 5], ["rollout", 40], ["ｔｅｓｔｓ", 212, 212]])` },
);
```

The zod schema is the single source. lang-core validates positional arguments against it, pairtty re-checks nested values with it, and `pairtty guide` prints it. The positional order is the key order of `z.object`. The tests then hold the component to the rest of the contract: its example must validate, some file in `examples/` must use it, and every example must render within 40, 80 and 160 cells with wide characters counted as 2. `bun run golden` writes the new golden text.

What a component can use, all in `packages/ui/src/context.view.tsx` and `packages/ui/src/ink/`. A component is a view, so it imports only models and other views:

- `useWidth()` is the cell width the component draws into. Ink only knows widths after layout, so containers that split space (`Row`, `Card`, `KV`) set it for their children with `<WithWidth width={n}>`.
- `<Para text prefix indent>` wraps a paragraph with **bold**, `code` and _em_ markup (a backslash before a marker writes it literally), breaking wide text (CJK, fullwidth forms, emoji) between any two characters. Ink's own `<Text>` wrapping only breaks at spaces and keeps a leading space on wrapped lines.
- `<Lines lines>` draws pre-laid-out styled lines. Flow, the charts, Table, Tree, Code and Diff are pure text renderers (`packages/ui/src/text/`) wrapped this way, because a layered graph layout or a braille plot is not something Ink's flexbox helps with.
- `useRenderOpts()` gives the doc's `baseDir`, `files` (the only way a component reads a file: `files.exists(path)` and `files.pngSize(path)`), whether the terminal shows kitty images (and its cell size), and `local(statementId)`, the viewer's interactive state for that statement.
- An interactive component also passes `interactive: { init, key, click, hint }` in its `pairtty()` metadata. The viewer routes keys to the focused statement through `key`. For the mouse, the component wraps each clickable part in `<Hit id={statementId} action="...">` (`packages/ui/src/context.view.tsx`). Hit reports its cells from the layout, and a click there calls `click(props, state, action, typed)`. `Choice` is the example: its options are `option:<i>` and its button is `send`.
- A component that asks for free text passes `field: (props) => ({ placeholder, multiline })` instead. The viewer draws its text field under the statement and sends the answer as `input` feedback. The component reads `{ sent }` from `local` to show the answer. `Input` is the one example.
- An interactive component can also open a one-line field of its own. Its `interactive.field(props)` gives the placeholder, a step returns `field: { open: text }` or `field: "close"`, and `key` and `click` get the field's text while it is open. The field's Send and Enter arrive as the click `send`. `Choice`'s other option works this way.
- A `check(props, { baseDir, files })` in the metadata rejects what a schema cannot, at `show` time.

Every statement is wrapped in an anchor (`packages/ui/src/registry.view.tsx`) that reads its row range from Ink's Yoga layout. The viewer uses those boxes for Tab focus, clicks, hover, the focus gutter and comments, so a component author does nothing for them.
