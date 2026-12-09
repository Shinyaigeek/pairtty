# `show` checks an argument as the value it evaluates to

`pairtty show` and `render_ui` validated a program on the parse tree: every argument had to be a literal, a list, a statement name or a component call, because the zod schema of each component was run on what lang-core parsed. `Text("a" + "b")` was refused with "expected string, received object", although the renderer evaluates it and draws `ab`. A second check, the scan that runs before lang-core, took any `name:` inside brackets for a named argument, so `{ rows: [] }` and `ok ? yes : no` were refused too. 12 of the 58 programs in the OpenUI spec's fixtures did not pass the scan, 11 of them for that reason.

`check` in `lang.usecase.ts` now evaluates the program the way the renderer does, with lang-core's `evaluateRoot` over a store at its declared defaults, and runs each component's schema on the evaluated props. An error lang-core reports while it evaluates, such as an unknown `@` function, is an error of the statement's line. The scan in `lang.model.ts` calls `name:` a named argument only where the innermost open bracket is a `(` and the token before the name is that `(` or a `,`. That is the one place a call takes an argument, and neither an object key nor a ternary branch can stand there. The scan now refuses one fixture program, `streaming/006-truncated-string-escape`, which ends inside a string, and `packages/conformance/test/gate.test.ts` holds it to that.

pairtty still runs no action and calls no tool. A `$state` variable is read at its default, and a `Query` or `Mutation` is accepted with a warning that names it, since its value never changes. The check and the drawing use the same defaults, so what `show` accepts is what the viewer draws. react-lang reads a `Query` as null in its first render, before the effect that seeds its defaults, and reports a component that fails on that null. It renders again with the defaults, and reports the errors again. The trial render now keeps only the latest report, where it kept every one, so `Text(q.s)` is not refused for a value it never draws.

Evaluation makes values the source only names. lang-core inlines every statement where it is used, sharing the node, so 30 lines that each add the line before to itself name a string of 2^29 characters, and evaluating it ran the check out of memory. `expandedSize` in `lang.model.ts` sizes the parsed tree as if every use were a copy, and multiplies an `@Each` template by its list. `check` refuses a program past 1,000,000 before it evaluates anything. The bound costs about 2 ms. A 200-row `@Each` measures 88,067 and `examples/structured.oui` 1,173.

A `Choice` or `Input` that `@Each` or a ternary draws has no statement of its own, so the viewer cannot tie an answer to it. `check` warns about each one, and about one written inline, which already had this gap.

## Considered options

- **Leave the gate and document it.** The README's checklist said so. A model that writes OpenUI Lang for another client writes expressions, and pairtty refused them with a message about named arguments that was false.
- **Skip the schema for any argument that is not a literal.** That accepts `Text(1 + 2)`, which draws nothing useful, and loses the did-you-mean for an enum picked by a ternary. Evaluating costs one more pass and keeps every message.
- **Refuse `Query` and `Mutation`,** because they can never load. The spec's own example programs use them, and their defaults draw a true empty state. A warning tells the agent what the user will see.

## Consequences

- An argument whose type depends on state is checked at the default only. Nothing changes state in the viewer, so the default is the only value it has.
- An error in a statement that `@Each` or a ternary draws is reported on the line of the statement that holds it, because lang-core drops the statement id of what those return.
- A `Query` whose defaults read the same `Query` evaluates its inner read as null.
- `show --stream` draws each chunk without the check, so a program past the bound still reaches the viewer while it streams. `show` refuses it when the stream ends.
- When the viewer learns to run actions, the check has to cover the values state can take, or validate again as it draws.
