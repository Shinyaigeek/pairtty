# MIT license and the files a public repository needs

pairtty was private and had no license, so nobody outside could legally use, copy or redistribute it, and GitHub's plugin marketplace and package metadata had nothing to show. It is now MIT licensed, with the `LICENSE` file at the root and `license: "MIT"` in every `package.json` and in `.claude-plugin/plugin.json`. MIT was chosen over Apache-2.0 because the project vendors nothing with a patent grant, the dependencies (Ink, React, zod, OpenUI) are all MIT, and a single short file is enough.

The same change adds `CONTRIBUTING.md`, `SECURITY.md`, a pull request template that asks for the ADR, and Dependabot for GitHub Actions and Bun. The root `package.json` and `packages/cli/package.json` carry `repository`, so tooling can find the source from the manifest. `.claude/` is ignored because Claude Code puts agent worktrees there.

## Consequences

`install.sh` and the README download from the latest GitHub Release, so the repository is usable from outside only after the first `v0.1.0` tag is pushed and the release workflow has run. Making the repository public, enabling private vulnerability reporting (which `SECURITY.md` links to) and pushing that tag are settings and release actions, not code, and are done by the maintainer.
