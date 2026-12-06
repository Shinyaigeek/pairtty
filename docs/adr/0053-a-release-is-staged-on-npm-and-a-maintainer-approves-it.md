# A release is staged on npm and a maintainer approves it

The `npm` job of the `v0.1.1` run failed with `403 OIDC permission denied for this action`. A trusted publisher that is created on npmjs.com after 3 September 2026 may always run `npm stage publish`, and may run `npm publish` only when that is allowed in the configuration. The five pairtty packages had the default. So 0.1.1 is on GitHub and Homebrew and not on npm.

The job now runs `npm stage publish`. A staged version is not public until a maintainer approves it on npmjs.com, which asks for 2FA. The maintainer chose this over allowing `npm publish`: a release then needs a person with the second factor, and a workflow run alone cannot put a version on npm.

The wrapper must still not be public before its platform packages are served (ADR 0052), and approval is now a person's step, in any order they like. So the job does not stage the wrapper at once. It stages the four platform packages, waits until npm serves their tarballs, which happens only after they are approved, and then stages the wrapper. The wrapper cannot be approved early because it is not there to approve. The wait is 30 minutes. When it runs out the job fails and names what is missing, and running the failed job again goes on from there.

## Considered options

- Allow `npm publish` in each trusted publisher. A release is then one tag push with no hand step, and a stolen or mistaken tag push is a public npm version.
- Stage all five at once and tell the maintainer to approve `pairtty` last. That is the order that broke the install of 0.1.0 when a person followed it by eye.
- Publish 0.1.1 to npm by hand. The version after it would meet the same refusal, and a version npm skips costs nothing.

## Consequences

- A release has two hand steps on npmjs.com, with a wait between them that the job holds open.
- A run that is run again before the platform packages are approved stages them a second time, and npm refuses a version that is already staged. The script takes a refusal whose message has the word `staged` for that case and goes on to the wait. npm's documentation does not give the message, so this match is a guess until a release shows the real text. If it is wrong, such a rerun fails with npm's own message, and the rerun after the approval passes.
- `npm stage` needs npm 11.15.0 or later. The job installs the latest npm, as before.
