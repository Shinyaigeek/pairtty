---
name: install-locally
description: Install this checkout of pairtty on the machine so every agent uses it, and later builds take effect without reinstalling. Use when the user asks to install pairtty, use it locally, make it global, link the CLI, skill or MCP server, or says a change does not show up in their pairtty.
---

# Install pairtty locally

Run from the repository root:

```sh
bun install
bun run install-local
```

`scripts/install-local.ts` builds `dist/pairtty` and creates these links. Each link points into this checkout, so nothing is copied:

- `~/.local/bin/pairtty` to `dist/pairtty`.
- `~/.claude/skills/pairtty`, `~/.agents/skills/pairtty` and `~/.gemini/skills/pairtty` to `skills/pairtty`. The script makes a skill link only for an agent whose home directory (`~/.claude`, `~/.agents`, `~/.gemini`) already exists.
- The Claude Code MCP server `pairtty` at user scope, running `~/.local/bin/pairtty mcp`.

You can run the script again. It prints one line for each link:

- `ok` means the link was already correct.
- `linked` means the script created or repointed the link.
- `skip` means that agent is not installed.
- `CONFLICT` means a real file, a real directory or a different MCP server is in the way. The script does not touch it and exits 1. Tell the user what is in the way. Do not delete it yourself.

Use `--no-build` to relink without building.

## After a change

- Code change: run `bun run build`. New `pairtty` processes use the new binary. A running viewer keeps the old one until the user quits it with `q` and reopens it. In Claude Code, the MCP server picks up the new binary after `/mcp` reconnects it or a new session starts.
- Skill change: edit `skills/pairtty/SKILL.md`. No build is needed.

Tell the user which of these restarts applies. Do not claim that a running viewer or MCP server already runs the new build.

If the script prints `note ... is not on PATH`, tell the user to add `~/.local/bin` to `PATH`.
