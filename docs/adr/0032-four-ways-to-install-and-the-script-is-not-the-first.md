# Four ways to install, and the script is not the first

pairtty had one install path, `curl ... install.sh | sh`. A script piped to a shell is a trust step many people decline, whatever the script checks afterwards, and the people pairtty is for are split on what they already have: a Claude Code installed natively brings no Node, and a developer with Node reaches for npm before anything else. So the README offers four paths and puts the script last: `npm install -g pairtty` (ADR 0031), `brew install Shinyaigeek/tap/pairtty`, the release binary downloaded and checked by hand with its `.sha256`, and `install.sh`, which does that last section for the reader. Every path installs the same binary from the same GitHub Release and checks the same checksum, so the choice is about trust and tooling, not about what gets installed. The landing page's hero shows the npm command.

The Homebrew formula lives in a tap repository, `Shinyaigeek/homebrew-tap`, because a formula must name each release's checksums, which exist only after the release workflow has built the binaries, and a repository other than pairtty's can take that commit without a cross-repository token. The tap's own workflow reads the latest release and its four `.sha256` files and rewrites `Formula/pairtty.rb` from them, hourly and on `workflow_dispatch`, so nothing in pairtty's release workflow knows about Homebrew. While no release is visible to it, it says so and changes nothing.

A binary two tools both replace ends up owned by neither, so `pairtty update` replaces only a binary `install.sh` or the user put in place. For one under `node_modules/pairtty-<os>-<arch>/bin` or a Homebrew `Cellar` it prints the package manager's command and exits 1, and the plugin's skill tells the agent to relay that line.

## Considered options

Only npm, as the one blessed path. It leaves out the people without Node, who are the ones Claude Code's native installer makes. A formula in pairtty's own repository tapped by URL. It needs the release workflow to commit the checksums back to a protected branch, or a token for a second repository. A `postinstall` download in the npm package, in place of platform packages. It is one more script to trust and fails under `--ignore-scripts` (ADR 0031).

## Consequences

- The tap repository goes public when pairtty does; its hourly workflow does nothing useful before that, and its formula cannot download from a private release.
- The install section of the README is also the landing page's install section and the skill's setup paragraph, by hand. A new path is a change to three files.
- `install.sh` stays, unchanged, for the reader who prefers one command and has read it.
