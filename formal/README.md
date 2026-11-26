# formal

Decisions about shared state, kept in a form a machine checks. One decision is one record, as in `docs/adr`, but each record also lists the checks that carry it, and CI runs them on every change to the code it governs. When the record and the code drift apart, CI fails.

```
formal/
├── INDEX.md     every record, one line each (generated). Start here
├── decisions/   the records, NNNN-name.md
├── tla/         TLA+ specs (.tla) and models (.cfg), to compare designs
├── quint/       Quint specs (.qnt), written at the code's own granularity and replayed against it
└── check.ts     runs the checks the records declare
```

`docs/adr` records why the code is shaped the way it is. A record here is for a rule about state that several processes share: the viewer, `pairtty show`, `pairtty feedback` and the MCP server all read and write the same files under `~/.pairtty`, and the filesystem gives them no transactions. An ADR that makes such a rule points at its record.

## Which tool

| Tool                                 | Fits                                                                     | What a pass means                                                |
| ------------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| TLA+ (TLC)                           | Several processes writing the same file, with crashes, kills and retries | Every state of a small model satisfies it; rejected designs fail |
| Quint `verify` (TLC, exhaustive)     | A state machine the code walks, written in the code's own terms          | Every state of the bounded spec satisfies it                     |
| Quint `run` (random)                 | A spec that time or counts keep from being finite                        | Thousands of runs from a fixed seed satisfy it                   |
| Quint `test`                         | Scenarios written in the spec (`run` definitions)                        | The spec behaves as the scenario says                            |
| Conformance test (`quint run --mbt`) | Replaying Quint traces step by step against the real store functions     | The code passes through the same states as the spec              |
| Counterexample test (`bun test`)     | The steps of a TLC or Quint counterexample, driven on the real code      | The counterexample does not happen in the code                   |

TLC and `quint verify` speak about the model, not the code. Two kinds of test tie them to the code.

- **Counterexample tests** take the steps a model found and drive them through the real `takeFeedback`, `appendFeedback` or `clearSession`, with the file system in the state the step needs. They fail before the fix and pass after it. A record names each by title.
- **Conformance tests** generate traces with `quint run --mbt`, map each action to a call on the real store, and compare the files with the spec's state after every step. A counterexample test only tries the steps someone thought of; a conformance test tries whatever the spec allows.

## Run

```bash
bun run formal                  # every record
bun run formal --only 0001      # one record
bun run formal which <path>…    # the records that govern these files
bun run formal index            # rewrite INDEX.md after adding a record
bun run test                    # includes the tests the records name
```

It needs Java and `bun install`. The TLC jar is downloaded to `~/.cache/pairtty-formal` on first use and its hash is checked. `quint verify` translates the spec with Apalache, which needs Java 21; when the `java` on `PATH` is older, set `FORMAL_JAVA_HOME` to a JDK 21.

```bash
FORMAL_JAVA_HOME=~/sdk/jdk-21 bun run formal
```

## Hunting for a hole

`.claude/skills/formal-hunt/SKILL.md` is the procedure: model today's code until TLC shows the hole, reproduce it on the real code, fix it, and accept the record. One pass ends in one record and four or five commits.

## Adding a record

1. Copy `decisions/TEMPLATE.md` to the next number.
2. Write the spec: TLA+ under `tla/<Name>/`, Quint under `quint/<Name>/`.
3. List the checks under `checks`. An `accepted` record needs at least one test that calls the real code.
4. List the code under `governs`, and make sure its directory is in the `paths` of `.github/workflows/formal.yml`.
5. Run `bun run formal index`.

A line under `checks` is one of these.

| Line                                            | Passes when                                                  |
| ----------------------------------------------- | ------------------------------------------------------------ |
| `tlc <spec.tla> <model.cfg> holds <P>…`         | the cfg checks `P` and TLC finishes without an error         |
| `tlc <spec.tla> <model.cfg> violates <P>`       | the cfg checks only `P` and TLC reports a counterexample     |
| `quint verify <spec.qnt> <Module> holds <P>…`   | TLC explores every state of `Module` and `P` holds           |
| `quint verify <spec.qnt> <Module> violates <P>` | TLC reports a counterexample to `P`                          |
| `quint run <spec.qnt> <Module> holds <P>…`      | 2000 runs of 30 steps from a fixed seed never break `P`      |
| `quint run <spec.qnt> <Module> violates <P>`    | the same budget finds a counterexample to `P`                |
| `quint test <spec.qnt> <Module>`                | every `run` definition in `Module` passes                    |
| `bun <path> :: <title>`                         | the file has a test with that title, and no `skip` or `only` |

`violates` is for rejected designs and known holes. A model that shows "this design breaks this invariant" answers the same proposal when it comes back. When a hole gets fixed, its counterexample disappears and the check fails, so a fix cannot land without updating the record.

## Changing a decision

Old records stay. The new record names the old one under `supersedes`, and the old one's `status` becomes `superseded`; its checks stop running. To keep the old model as a rejected design, the new record takes it over with `violates`.

## What check.ts checks

- Every file a record names exists. A `governs` path that is gone fails the run: the code moved and the record did not follow.
- Every `.cfg`, `.tla` and `.qnt` belongs to a live record. A file that only holds definitions another spec imports is checked through that spec.
- Every `governs` path is under a `paths` entry of `formal.yml`.
- Every invariant a record names is checked by its cfg, or defined in its Quint spec.
- An `accepted` record names at least one test that calls the real code.
- Every test a record names exists by title, in a file without `skip`, `todo`, `only` or `failing`. `bun run test` runs them; check.ts does not.
