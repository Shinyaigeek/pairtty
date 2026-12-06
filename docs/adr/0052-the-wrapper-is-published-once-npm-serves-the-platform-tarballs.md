# The wrapper is published once npm serves the platform tarballs

When 0.1.0 was published, `npm install -g pairtty` installed a `pairtty` that could not start for about five minutes. The registry listed version 0.1.0 of each platform package, and the tarball URLs of two of them still answered 404. The platform packages are optional dependencies, so npm left them out without an error, and the launcher then found no binary. The platform tarballs are about 50 MB each and the wrapper is 5 kB, so the wrapper is ready long before they are.

`scripts/npm-publish.ts` now asks the registry for the tarball of every platform package before it publishes the wrapper, and publishes the wrapper only when all of them answer. It asks every 15 seconds for up to 20 minutes, then fails and names the tarballs that are missing. Running the failed job again goes on from there, because the platform packages are skipped as already published (ADR 0047).

## Considered options

- Make the platform packages `dependencies`. The install would then fail loudly, but it would also fail on every machine, because each platform package refuses the other operating systems and CPUs.
- Wait a fixed time. The wait for 0.1.0 was between a few seconds and five minutes per package, so a fixed time is either too short or slows every release.
- Wait in the launcher or tell the user to try again. The user cannot tell a release in progress from a broken package.

## Consequences

- A release run takes as long as npm takes to serve the largest tarball. The window in which `pairtty@latest` points at a version that cannot be installed is closed, as far as one request from the runner can tell. A CDN edge that lags behind the one the runner asked can still answer 404 for a moment.
- A status other than 200 or 404 stops the run, for the same reason `lookup` stops on one: an outage must not be read as a tarball that is on its way.
