# Rules about shared state are records that a model checker runs

The viewer, `pairtty show`, `pairtty feedback` and the MCP server are separate processes that read and write the same files under `~/.pairtty`, with no transaction between them. Whether a feedback item reaches the agent exactly once, or a cleared session stays cleared, depends on how their steps interleave and where one of them is killed, and an example-based test only covers the interleavings someone thought of. `formal/` holds one record per such rule, in the shape armin and nobori already use: the record states the rule, a TLA+ or Quint model checks every interleaving of a small instance, a test drives the counterexample the model found through the real store functions, and `formal/check.ts` fails CI when a record names a file, invariant or test that is not there. `formal/README.md` describes the format and `.claude/skills/formal-hunt/SKILL.md` the procedure for finding a hole and fixing it. An ADR that changes such a rule links its record instead of restating it.

## Considered options

Property-based tests alone call the real code, but they sample interleavings at random, and the interesting ones (a process killed between two syscalls, two waiters breaking the same stale lock) are rare enough that a random schedule almost never hits them. TLA+ alone checks every interleaving but only of the model. Quint is added next to TLA+ because its traces can be replayed against the code (`quint run --mbt`), which catches a model that no longer matches the code.

## Consequences

- `bun run formal` needs Java, and `quint verify` needs Java 21. CI installs Temurin 21 in `.github/workflows/formal.yml`, which runs when `formal/` or a governed package changes.
- The tests a record names run in the ordinary `bun run test`; `formal/check.ts` only checks that they exist and cannot be skipped.
