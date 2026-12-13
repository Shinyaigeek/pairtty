# The README holds what a user needs, and the rest moves to docs

The README had grown to 618 lines and 80 KB. It held the install paths and the commands next to the client checklist of the OpenUI spec, the benchmark tables, the tsconfig aliases and the import rules of each package. The site gives each second-level README heading its own page, so it had 17 pages with the same mix. A reader who wanted to try pairtty had to find the parts for them among the parts for a contributor.

The README now holds what a person needs to install pairtty, give it to an agent, use the viewer, write a program, read the feedback and set the config, and it says where pairtty stops. It is about 340 lines and 21 KB. Nothing was deleted. The text moved unchanged, apart from its links:

- `docs/reference.md` has the six user-facing sections as they were: Install, Agents, Use, OpenUI Lang, Feedback and Config. The README keeps a short version of each and links to the long one.
- `docs/internals.md` has how react-lang reaches Ink, how images are drawn, the measurements, the packages, the roles and every limit.
- `docs/conformance.md` has what each fixture level measures and the client checklist. The fixture table stays in the README, where `bun run conformance` writes it.
- `CONTRIBUTING.md` has the scripts and how to add a component.

`REGISTRY` in `scripts/site.ts` lists 11 pages instead of 17, and the `Extend` and `Internals` nav groups are gone. A README link to `docs/<name>.md` goes to the file on GitHub, as a link to `CONTRIBUTING.md` already did. The landing page lost its release-binary and from-source install steps and its cost section, which the docs pages still cover.

## Considered options

- **Keep one long README and fold sections in `<details>`.** The file stays as long for whoever edits it, and the site still builds a page for each heading.
- **Build site pages from `docs/*.md` too.** The moved pages are for contributors, who read them next to the code. Giving them site pages would put back the mix this change removes.
- **Delete the moved text and rely on the ADRs.** An ADR says why something was decided, not how the pieces fit today. The checklist and the measurements are current facts that no ADR holds in one place.

## Consequences

- A link to `README.md#numbers`, `#development`, `#packages`, `#adding-a-component`, `#images` or `#how-react-lang-reaches-ink` from outside the repository no longer lands on a heading, and the site pages under those slugs are gone.
- `scripts/conformance.ts` and the e2e test that reads the component list still read the README, so those two blocks did not move.
- Older ADRs name README sections that have moved. They are left as they were written.
