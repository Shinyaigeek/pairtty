# One script installs pairtty by linking the checkout

Installing pairtty took three separate steps. You linked the binary, registered the MCP server and linked the skill, and the skill went only to Claude Code. `scripts/install-local.ts` (`bun run install-local`) now builds and does all three steps. It links the skill into `~/.claude/skills`, `~/.agents/skills` and `~/.gemini/skills`, so Codex, opencode, pi and Gemini CLI find it too.

Every step makes a symlink into the checkout instead of a copy. So a `bun run build` or a skill edit reaches every agent with no reinstall. The build replaces `dist/pairtty` with a new file instead of writing over it, so a build also succeeds while a viewer or MCP server is running.

The script can run again. A link that is already right stays as it is. A link that points elsewhere is replaced. A real file or directory, or an MCP server with another command, is a conflict. The script reports the conflict, exits 1 and does not touch it. A skill link is made only for an agent whose home directory exists, so the script never creates a directory for an agent that is not installed.

The `install-locally` skill, which teaches an agent to run the script, lives in `.agents/skills`. `.claude/skills` links to it, so every agent reads one file.
