# Ship as a Claude Code plugin with released binaries

pairtty worked only from a local checkout. You built the binary yourself and linked the skill and the MCP server by hand. To let other people use it, the repository is now a Claude Code plugin marketplace, and every tagged version attaches prebuilt binaries to a GitHub Release.

The plugin (`.claude-plugin/plugin.json`) brings the `skills/pairtty` skill and an MCP server that runs `pairtty mcp`. It does not include the binary. A plugin is a git checkout, and the binary is about 112 MB per platform. So the binary comes from `install.sh`, which downloads the asset for the OS and CPU from the Release. When `pairtty` is missing, the skill tells the agent to give the user that install command and to run it only when the user agrees. An agent does not pipe a script into a shell on its own.

`release.yml` builds each binary on a native runner, not by cross-compiling from Linux. That way each one runs on its own platform before it ships: it is installed through `install.sh` and renders a doc. Bun can cross-compile the macOS binaries on Linux, but nothing on Linux can show that they start on a Mac. The workflow checks that the tag, `packages/cli/package.json` and `.claude-plugin/plugin.json` name the same version, so the plugin's skill never describes a CLI that differs from the released one.

## Consequences

The repository is private. The plugin install and `install.sh` work only for people with read access until it is made public.
