# Bun is pinned to one release everywhere and bumped as one

pairtty names its Bun release in seven places: the three workflows, the `engines` field of `package.json`, the README, the CONTRIBUTING guide and the landing page. The workflows run on that exact release, and the other four tell a person building from source that this release or newer is required. The two are kept equal, so the floor the docs promise is the release CI proves. When Bun moves, every place moves to the same number in one commit, with a search over the tracked files for the old number to show nothing was missed. This bump takes Bun from 1.3.13 to 1.4.5, and the check is the CI suite itself, run locally on the new release: lint, format, typecheck, the unit tests, the build and the e2e suite, with `bun.lock` unchanged under `--frozen-lockfile`.

## Considered options

A `.bun-version` file read by `setup-bun` would cut the three workflow pins to one, but the four prose mentions and the `engines` field would stay, so the number would still live in five places. It was left for the day the workflows diverge from each other.
