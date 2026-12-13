# The README, the site and CONTRIBUTING say only what a reader needs to start

The README had grown to 618 lines and 80 KB. It held the install paths and the commands next to the client checklist of the OpenUI spec, the benchmark tables, the tsconfig aliases and the import rules of each package. The site gives each second-level README heading its own page, so it had 17 pages with the same mix. A reader who wanted to try pairtty had to find the parts for them among the parts for a maintainer.

The README is now 185 lines and 9 KB: what pairtty is, how to try it, install it and give it to an agent, the commands and keys, the language with one example, one feedback item, a config sample, the conformance table and six limits. The detail was cut, not moved. A first version of this change moved it into `docs/reference.md`, `docs/internals.md` and a longer `CONTRIBUTING.md`, which made those files long instead and left the same amount to keep true.

What was cut is still found where it is kept true without a second copy:

- `pairtty` with no argument lists every command and flag, and `pairtty guide` every component and argument.
- The ADRs in this directory hold each decision and its limits.
- The code and its tests hold the rest: the multiplexer commands, the measurements (`bun run bench`), the package boundaries (`test/boundaries.test.ts`).
- The long README is in git, last at tag `v0.2.1`.

`REGISTRY` in `scripts/site.ts` lists 11 pages instead of 17, and the `Extend` and `Internals` nav groups are gone. The landing page keeps the hero, the loop, the components and the install commands. `CONTRIBUTING.md` is the setup, the rules for a change, how to add a component, the release steps and how to report a bug.

## Considered options

- **Move the detail to other files.** Tried first, see above.
- **Keep one long README and fold sections in `<details>`.** The file stays as long for whoever edits it, and the site still builds a page for each heading.

## Consequences

- The spec's client checklist, the benchmark tables and the per-multiplexer notes are no longer in any current document. Someone who needs one reads the code, the ADR that decided it, or the README at `v0.2.1`.
- A link to `README.md#numbers`, `#development`, `#packages`, `#roles`, `#adding-a-component`, `#images`, `#streaming` or `#how-react-lang-reaches-ink` no longer lands on a heading, and the site pages under those slugs are gone.
- `scripts/conformance.ts` and the e2e test that reads the component list still read the README, so those two blocks stayed as they were.
- Older ADRs name README sections that are gone. They are left as they were written.
