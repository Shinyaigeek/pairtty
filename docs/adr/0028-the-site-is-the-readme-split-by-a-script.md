# The site is the README, split by a script

pairtty had no website. The README is the one place that documents it, and it has grown to a dozen sections a reader scrolls through to find the config keys or the viewer's keys. A site at `https://shinyaigeek.github.io/pairtty/` now has a hand-authored landing page in `site/src/index.html` and documentation pages that `scripts/site.ts` generates from the README. `bun run site` writes `site/dist`, and `.github/workflows/pages.yml` deploys it to GitHub Pages on a push to `main` that touches the README, the CHANGELOG, `docs/`, `site/` or the script.

`REGISTRY` in `scripts/site.ts` maps each README `## ` heading to a page slug and a nav group. Two `### ` headings, `Viewer: mouse and keys` under Use and `Packages` under Development, are lifted into pages of their own. The parent keeps what comes before the lifted heading. Contributing and License are in the table as Project pages, because the README has them. The CHANGELOG, an ADR index and one page per ADR are generated too. `LINK_RULES` maps every relative link a source may hold: a screenshot goes to `screenshots/`, an ADR or the CHANGELOG to its page, a README anchor to the page that now holds that heading, and a repository file such as `examples/diagram.oui` to its GitHub URL. Every link is written relative to the page, so the site works under any base path and from `file://`. Headings get GitHub's ids, so `#config` still lands. Each page goes into `site/src/docs-shell.html` through five slots, `{{title}}`, `{{content}}`, `{{nav}}`, `{{prefix}}` and `{{source}}`, and a slot with any other name fails the build. Everything else in `site/src` is copied as it is, so the designed landing page and stylesheet need no change to the script.

`test/site.test.ts` runs the script into a temporary directory and reads the output. It checks that every relative `href` and `src` resolves to a file and every fragment to an id, and that every page's nav lists every registry page. CI runs `bun run site` after the build, so a pull request that breaks the site fails `test`.

## Considered options

- **A docs framework such as VitePress or Astro Starlight.** It needs its own content tree, which drifts from the README, and its dependency tree is larger than pairtty's. The script depends only on `marked`.
- **GitHub Pages' Jekyll default.** It cannot split one README into pages, and a Jekyll theme would ignore the site's design.
- **Writing the docs pages by hand.** They would drift from the README after the next change to either.

## Consequences

- A new README `## ` section fails the build until `REGISTRY` has an entry for it, and an entry whose heading the README no longer has fails it too. Adding a section is a decision about where it goes on the site.
- A relative link the rules do not know fails the build. A link from one ADR to another, which no ADR has yet, needs a rule first.
- The README stays the single source. The site has no text of its own outside `site/src`.
- The repository is private, so Pages publishes nothing until the repository is public or on a paid plan. The repository's Pages source must also be set to GitHub Actions before the first deploy.
