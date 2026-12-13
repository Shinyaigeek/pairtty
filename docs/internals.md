# Internals

How pairtty is built, what it costs and where it stops. The [README](../README.md) has what you need to use it.

## How react-lang reaches Ink

react-lang's web build wraps its output in `<div>`. Ink renders only its own host elements and silently drops the rest, so the screen stays blank. react-lang also ships a React Native build whose only host elements are `View`, `Text`, `Pressable` and `ActivityIndicator` from `react-native`. `tsconfig.json` points `@openuidev/react-lang` at that build and `react-native` at `packages/ui/src/ink/native.tsx`, where `View` is an Ink `Box`. Bun applies tsconfig paths at runtime, in `bun test` and in `bun build --compile`, so no bundler plugin is involved. There is one `tsconfig.json`, at the repo root, and no package has its own: Bun takes the nearest one above the importing file, so a package tsconfig would hide the aliases from that package. `bunfig.toml` keeps the install hoisted, so the aliases also reach Ink and react-lang in the root `node_modules`.

Two more aliases live in the same block: `react-devtools-core`, which Ink imports, goes to a stub, and `string-width` goes to `packages/ui/src/ink/string-width.ts`, which calls `Bun.stringWidth` (see below). `packages/ui/test/seams.test.tsx` fails if any alias stops applying, if react-lang's web build stops emitting `<div>` (the seam may then be removable), or if the width table in `packages/ui/src/text/width.model.ts` and `Bun.stringWidth` disagree on any character pairtty draws.

## Images

Inside a terminal with kitty graphics (herdr with `kitty_graphics = true`, kitty, Ghostty, WezTerm) `Image` transmits the PNG once and draws it with unicode placeholders. The placeholders are ordinary characters inside an Ink `<Text>` whose truecolor foreground encodes the image id, so they take part in layout, scroll and clip like any text. The encoding is in `packages/ui/src/kitty.model.ts`. The viewer asks the terminal at startup and reads the cell size in pixels to keep the aspect ratio. Other terminals see a labelled box with the file name and size. `PAIRTTY_IMAGES=0` or `1` overrides the detection.

`bun scripts/herdr-kitty.ts` runs the viewer in a throwaway named herdr session and checks that herdr answers the query and the Image draws as placeholder cells. Whether the pixels reach your screen depends on the terminal herdr itself runs in, which this box cannot see.

## Numbers

Measured on a 16-core Linux box with `bun scripts/bench.ts`: 20 runs for `show` and `feedback`, 10 viewer starts in a 120x40 tmux pane rendering `examples/structured.oui`, images off.

|                                                          | `dist/pairtty`              | `bun packages/cli/src/cli.command.ts` |
| -------------------------------------------------------- | --------------------------- | ------------------------------------- |
| `show` cold start, spawn to exit                         | 57.8 ms median, 65.8 ms p90 | 118.9 ms median                       |
| `feedback` (loads no rendering code)                     | 30.9 ms median              | 20.2 ms median                        |
| `view` first paint, process start to first frame written | 80.9 ms median, 88.2 ms p90 | 161.0 ms median                       |
| `view` first paint seen by tmux                          | 98.0 ms median              | 180.6 ms median                       |
| Viewer RSS after first paint                             | 121.4 MB                    | 150.3 MB                              |
| Viewer RSS after 7 docs and history browsing             | 113.5 MB                    | 141.8 MB                              |

For scale, `bun -e 1` takes about 10 ms and an idle Bun process holds 31 MB.

What dominates, from `bun scripts/build.ts scripts/breakdown.ts dist/breakdown && dist/breakdown` (compiled the same way as `dist/pairtty`, three runs agree within a few ms):

| Step                                                                         | Time        | RSS after     |
| ---------------------------------------------------------------------------- | ----------- | ------------- |
| runtime start and loading the 1 MB bundle, before any pairtty code runs      | about 25 ms | 57 MB         |
| import zod, lang-core, React                                                 | 4 ms        | 60 MB         |
| import Ink (Yoga's WebAssembly, chalk, its dependency tree)                  | 13 to 14 ms | 75 MB         |
| import react-lang and pairtty's components, `createLibrary`                  | 3 ms        | 78 MB         |
| `check()`: lang-core parser from the JSON schema, parse, zod, checks         | 6 ms        | 82 MB         |
| first `renderDoc()`: react-lang parse, React render, Yoga layout, Ink output | 26 to 32 ms | 120 MB        |
| a second `renderDoc()` (Choice keys and resizes pay this)                    | 10 to 13 ms | 123 to 136 MB |

So `show` is runtime and bundle load plus Ink's import: the components import Ink at module top, and validation needs the component modules for their zod schemas. The viewer's first frame adds one cold React render with Yoga layout, which is also where the extra RSS comes from: the first render grows the heap by about 38 MB.

A stream, from `bun run bench:stream` on the same box: `examples/structured.oui` one line at a time (59 chunks) into a 120x40 viewer. The byte counts come from the viewer's reducer and paint run in the benchmark's own process, and the latency from the compiled binary and a viewer in tmux.

|                                                                          | Whole frame per chunk | Rows that differ            |
| ------------------------------------------------------------------------ | --------------------- | --------------------------- |
| Bytes painted per chunk, median                                          | 2044                  | 73                          |
| Bytes painted for the whole stream, reader following the end             | 116 KB                | 13.7 KB                     |
| Bytes painted for the whole stream, reader at the top                    | 117 KB                | 8.1 KB                      |
| A chunk written to stdin until tmux shows it, chunks 300 ms apart (n=30) |                       | 35.9 ms median, 40.5 ms max |

25 ms of that time is the viewer waiting for `docs/` to settle after a change, and one look at the tmux pane takes 2.3 ms, which bounds how exactly it is measured. `show --stream` writes at most once in 50 ms while the stream is open, so the viewer draws every write for as long as one draw fits in that time, which holds up to about 12 KB of program.

Two fixes are already in these numbers. Ink measures every cell through the `string-width` package, whose per-grapheme `\p{RGI_Emoji}` regex was half of a frame's CPU time under Bun; aliasing it to `Bun.stringWidth` cut a warm render of the example from 23 ms to 7 ms when run from source. And `bun build --compile` alone bundles and runs React's development build; `scripts/build.ts` defines `NODE_ENV=production` and turns off development JSX together, and emits bytecode. The define alone crashes the viewer, because Bun still emits `jsxDEV` calls that production React does not export.

## Packages

Dependencies point one way, and `test/boundaries.test.ts` fails on an import that goes against them or that a package does not declare.

```
@pairtty/store  <-  @pairtty/ui  <-  @pairtty/viewer  <-  pairtty (packages/cli)
```

- `packages/store` is the filesystem bus. `session/`, `doc/` and `feedback/` each hold a model (the types and what is pure) and a repository (the files under `~/.pairtty`), `viewers.repository.ts` is the registry of running viewers, and `home.repository.ts` is where the files live and how one is written whole. `prune/` decides what `pairtty prune` removes as a pure function over a listing of the sessions (`prune.model.ts`), lists and removes the files (`prune.repository.ts`), and joins the two (`prune.usecase.ts`).
- `packages/ui` is the language and the components. `registry.view.tsx` lists every component and builds the react-lang library, wrapping each renderer in a statement anchor. `lang/` is validation: `lang.model.ts` scans a program for line numbers and hints, and `lang.usecase.ts` runs lang-core, zod and the component checks. `config/` parses the `[components]` config section into the components an agent may call, and `expand.model.ts` expands custom components. `render/render.view.tsx` renders a program to ANSI lines with `ink`'s `renderToString`, and returns statement row ranges and image placements from the layout. Its `renderDoc` throws on any error, and its `renderStream` draws a program that is still arriving and returns diagnostics instead. `text/` holds the pure text renderers, the Markdown block parser and the width table. `kitty.model.ts` is the kitty placeholder encoding, `palette.model.ts` the two themes, and `image.repository.ts` the only file in the package that opens a file.
- `packages/viewer` is the viewer. `state/state.model.ts` is the state, and `state/state.usecase.ts` is a pure reducer from state and an event (a key, a mouse report, a paste, a doc) to a new state and effects. `doc.view.ts` renders the doc and splices text-field boxes in between its lines, so scrolling, painting and clicks count the same rows. `frame.view.ts` composes header, gutter, fields and footer and returns the click regions it drew, and `hitAt` maps a cell to what is there. `editor.model.ts` is the text field and `keys.model.ts` parses raw input. `paint.view.ts` turns the frame on screen and the next frame into the bytes for the rows that differ. `tui.command.ts` is the loop, and with `terminal.repository.ts` the only part that touches the terminal.
- `packages/cli` is the `pairtty` command: `cli.command.ts`, `mcp.command.ts` the MCP server, and `show/show.usecase.ts`, which both use to validate and store a doc. `show/stream.usecase.ts` is `show --stream`: it stores the text so far as chunks arrive and validates it at the end. `config/` finds, reads and checks the config file, and `panes/panes.repository.ts` opens a viewer pane in each multiplexer it knows, one table entry per multiplexer. `update/` is `pairtty update`, and `version/` compares versions and finds the plugin's.
- `packages/conformance` runs the OpenUI spec fixtures and ships nothing. `fixtures.repository.ts` fetches them at a pinned commit. For level 2, `host.model.ts` is a pure reducer from an input event to focus, drafts and effects, `host.usecase.tsx` mounts a program with Ink's `render()` and feeds it terminal bytes, and `components.view.tsx` draws the fixtures' test library. It imports `@pairtty/ui` and `@pairtty/viewer`, and no package imports it.
- `packages/e2e` is the black-box suite. It imports no other package, so it can only do what a user or agent can do. `src/harness.ts` gives each test its own `PAIRTTY_HOME` and tmux server, and fails with the screen attached when an expected state never appears.

A package's `exports` in its `package.json` is its public surface. There are no barrel files, because `pairtty feedback` must not load React and Ink just to read a file, so each entry is one module, and its subpath keeps the role suffix (`@pairtty/store/doc/doc.repository`) so the lint below can read it.

## Roles

Every source file in the four packages above `e2e` ends in the role it plays, and a role imports only the roles in its row ([ADR 0043](adr/0043-a-file-name-ends-in-its-role-and-roles-import-one-way.md)). `bun run lint` fails on an import against the table, with a message that names the fix.

| Role       | File              | Holds                                                                                                    | May import                             |
| ---------- | ----------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| model      | `x.model.ts`      | types and pure functions                                                                                 | model                                  |
| repository | `x.repository.ts` | the only code that touches the world: files, the environment, the network, child processes, the terminal | model, repository                      |
| view       | `x.view.ts(x)`    | what is drawn: Ink components, frames, ANSI, text for the user                                           | model, view                            |
| usecase    | `x.usecase.ts`    | one operation, or the logic of one actor; it calls repositories, models and views                        | model, repository, view, usecase       |
| command    | `x.command.ts`    | a process entry point and its wiring: the CLI, the MCP server, the viewer loop                           | every role; only a command imports one |

A model, a view and a usecase import no `node:fs`, `node:os`, `node:child_process`, `node:net` or `bun`, and use no `process` or `Bun` global. A view that needs a file gets it passed in, as `Image` gets `files` from the render options. A noun with files of more than one role has a directory (`doc/doc.model.ts`, `doc/doc.repository.ts`); a noun with one file stays flat. The three shims under `packages/ui/src/ink` that `tsconfig.json` points at keep the names of the packages they stand in for.

## All limits

- A paste that stalls for more than a second counts as one whose end marker was lost. What arrived is pasted, and the rest then arrives as keys.
- A process that dies holding a session's cursor lock blocks its readers for 2 seconds, then a reader removes the lock. Checking its age and removing it are two steps, so if a second reader takes the lock between them, one item can reach two readers. It takes a crash inside a few milliseconds of work plus concurrent readers.
- Every key or click that changes interactive state re-renders the whole doc through React and Yoga, 10 to 13 ms in the binary. Scrolling, hover and typing in a field do not; the rendered lines are memoized.
- Every chunk of a stream parses and draws the whole text so far, 10 to 13 ms in the binary. The viewer keeps no React tree between frames, so react-lang's cache of completed statements is not used.
- A stream is drawn leniently only while it is open. A stream that ends as an invalid program is drawn as one error block, like any stored doc that fails, and what it showed before is gone from the pane.
- A program of about 0.1 MB takes the viewer 240 ms to draw for each chunk, and one of 1.2 MB takes 2.2 s and 2.3 GB, so the viewer does not keep up with a stream that large.
- A chunk clears a text selection in the pane, so text cannot be dragged over while its doc streams. The history list keeps the title a streamed doc had at its first chunk until that doc is opened.
- `render_ui` does not stream, because an MCP tool call delivers its arguments whole. Streaming is `pairtty show --stream` only.
- With custom components in the config, a streamed statement that calls one is drawn when its line ends, not while it arrives. The viewer does not read the config, so a component the config turns off is drawn while the stream is open.
- A statement cut off inside an enum argument, such as `Callout("hi", "wa`, disappears for that chunk, because lang-core checks enums only when the stream ends and the component throws on the half value.
- A `show --stream` ended by SIGKILL leaves its doc marked as streaming until the doc is replaced or cleared. A `pairtty clear` while a stream is open is undone by the next chunk.
- A reader who follows a streaming doc longer than the pane gets every row rewritten by each chunk that adds a row, because every row moves. The viewer does not use the terminal's scroll regions.
- The viewer assumes the terminal still shows what it last painted. Text another program writes into the pane stays until a resize or until those rows change.
- `show` checks a `$variable` at its starting value only. A value an action sets later is not checked, and a doc that cannot draw it becomes one error block until the variable changes again or the doc is replaced.
- A `@ToAssistant` context, and every argument of a plan, is evaluated when the doc is drawn, after the bound `$variable` takes the answer but before the plan's own steps run. In `Action([@Set($n, 2), @ToAssistant("n", {n: $n})])` the context carries the old `$n`, as it does in react-lang.
- A bound `Input` does not start its field from its variable, and a bound multi `Choice` does not start with text typed into its other option.
- A comment box goes under the statement's outermost enclosing block that is not a Stack, so a comment on a Text inside a Card or a Row opens under the whole Card or Row.
- The e2e types wide characters (fullwidth forms) with `tmux send-keys`, including one character split across two reads. A macOS IME over SSH and herdr was only checked by hand.
- `show` loads Ink, because the zod schemas live next to the Ink renderers. Splitting schemas from renderers would likely cut `show` by the 11 ms Ink import (an estimate from the breakdown, not measured), at the price of two files per component instead of one.
- The aliases in `tsconfig.json` depend on react-lang shipping a React Native build with that small set of host elements. `packages/ui/test/seams.test.tsx` is the tripwire.
- `Flow` uses a simple layered layout. Up to about 8 nodes it reads well.
- Only PNG is supported.
- The light palette needs a terminal that answers OSC 11, or `theme` set. tmux 3.0a and herdr do not answer, so there the viewer falls back to dark. tmux's changelog says tmux answers from 3.2 when it has a colour for the pane, and from 3.4 asks the outer terminal for one; those versions were not tried.
- The light palette is tuned for white and near-white backgrounds. A mid-grey background counts as light, and the light palette reads worse on it.
