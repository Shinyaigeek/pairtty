# CI runs the binary on pull requests and both targets on main

Nothing ran the suite on a pull request. `.github/workflows/ci.yml` runs typecheck, the unit tests and the build, then the e2e suite against the compiled binary. Pushes to `main` also run the e2e suite from source. The binary is what users run, and on the 2-core runner it takes about 2 minutes where the source takes about 4, so a pull request run takes about 2 minutes 20 seconds, down from 6 to 7.

The `test` job is a required check on `main`, including for admins, so all changes go through a pull request. Bun, the runner image (`ubuntu-26.04`) and the actions are pinned, so an upgrade is a deliberate edit.

## Considered options

- **Excluding admins from the required check.** The only committer is an admin, so the check would require nothing. To bypass it in an emergency, run `gh api -X DELETE repos/Shinyaigeek/pairtty/branches/main/protection/enforce_admins`.
- **Requiring branches to be up to date (`strict`).** With one committer, the extra update and rerun catch little.

## Consequences

- A source-only failure shows up only after the merge, on `main`.
- Renaming the `test` job blocks every pull request until the branch protection names the new job.
- The e2e suite uses one worker per core and waits up to 15 seconds by default. Eight workers on 2 cores timed tests out without shortening the run, and a long wait costs time only when a test was going to fail.
