# A comment holds only a reason the code cannot show

The repository is about to become public, and its source had about 540 comment lines. Most said what the next line does, repeated a name or a signature, narrated a test, or put a usage note on top of a script. Readers have to check that kind of comment against the code, and it goes stale when the code changes. A comment now stays only when it holds a reason the code cannot show: a constraint from outside the code (a tool, a protocol, a terminal, an older pairtty on disk), or a trap that looks like a bug but is deliberate. Before a reason stays as a comment, try to say it in code: a better name, a named constant, an assertion or error message, or a test title. Two reasons moved into code this way. The theme's luminance threshold became `LUMINANCE_WHERE_BLACK_TEXT_CONTRASTS_MORE_THAN_WHITE`, and prune's old launch marker file became `launchMarkerFromBeforeLaunchesDir`. Comments that rest on a model or a record now cite the record under `formal/decisions` or `docs/adr`.

## Consequences

- The rule does not cover shebangs, directive comments, the version notes after pinned action SHAs in workflows (dependabot reads them), the header of `install.sh` (the README tells people to read that script before they run it), or anything under `formal/tla`, `formal/quint` and `docs/`.
- Scripts lost their usage headers. The README, `package.json` and the release workflow show how each script people run is run.
- JSDoc on internal functions is gone, so an editor's hover shows the signature without prose. The two kept doc comments are on `Interactive`, the interface a component implements.
