# Security

pairtty runs on your machine and stores its state under `~/.pairtty`.

## Network

One command uses the network. `pairtty update` asks the GitHub API for a release of `Shinyaigeek/pairtty`, then downloads the binary and its `.sha256` file from that release over HTTPS. `PAIRTTY_RELEASE_URL` replaces the API address. No other command opens a connection: `show`, `view`, `feedback`, `mcp` and the rest read and write local files only.

pairtty bundles the OpenUI parser, `@openuidev/lang-core`, which contains usage telemetry. That telemetry is off unless the environment sets `OPENUI_RUNTIME_TELEMETRY_ENABLED`, and pairtty never sets it. `DO_NOT_TRACK=1` or `OPENUI_TELEMETRY_DISABLED=1` keeps it off even then.

Installing pairtty downloads the binary from GitHub Releases or the npm registry, depending on the path you pick in the [README](README.md#install).

If you build from source, `@openuidev/lang-core` has a postinstall script that reports the install. Bun does not run the postinstall scripts of dependencies unless the project trusts them, and this project trusts none.

## Report a vulnerability

Do not open a public issue. Report it through [GitHub's private vulnerability reporting](https://github.com/Shinyaigeek/pairtty/security/advisories/new).
