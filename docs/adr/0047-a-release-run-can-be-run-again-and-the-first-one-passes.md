# A release run can be run again, and the first one passes

The release workflow could not finish its first run and could not be run twice. The `npm` job published every tarball through trusted publishing, which npmjs.com sets up per package only after the package exists, so the `v0.1.0` run had to end red. A second run stopped at the first step that had already worked: `gh release create` refuses a tag that has a release, and `npm publish` refuses a version that is on the registry. A release that failed halfway needed a new version number.

`scripts/npm-publish.ts` now asks the registry about each package before it publishes. A version that is already there is skipped. A package npm has never seen is left to a hand publish, and the run carries a warning that names the tarball and the command. Any other package is published. The wrapper waits when a platform package it depends on is left to a hand publish, because a wrapper on npm before its platform package is an install that fails. The release job uploads its files over a release that is already there and takes it out of draft, which is the state `gh release create` leaves when it fails between the upload and the publish.

## Considered options

- Fail the `npm` job on the first release, as before. A red run that is expected teaches the maintainer to ignore a red release run.
- Skip the publish when it fails. A package that has a trusted publisher and still fails must stop the run, so the script decides from what the registry holds, before it publishes, and treats an answer it cannot read as an error.
- `workflow_dispatch` with a tag input. Running the failed jobs of the tag's own run again does the same with no new trigger.

## Consequences

- Running all jobs again rebuilds the binaries, and the release then carries the new files and their checksums. The npm packages of that version keep the first build. Run only the failed jobs again to keep one build.
- The build job runs the plan with `--dry-run` on pull requests that touch the release, so a change to the script meets the real registry before a tag does.
