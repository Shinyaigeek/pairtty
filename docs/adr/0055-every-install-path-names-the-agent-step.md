# Every install path names the agent step

pairtty does nothing for a user until their agent has the pairtty skill, and a user who had just installed the binary was not told so. The README explained the plugin and the skill in `## Agents`, twenty sections below `## Install`. `install.sh` ended with `installed <path>`, and the README of the npm package ended with `pairtty view`.

The install is now described as two steps wherever a user meets it. `## Agents` comes right after `## Install` in the README, and `## Install` says that the second step is there. `install.sh` prints the Claude Code plugin command and a link to `## Agents` after it installs the binary, and the npm package's README has the same two lines. `## Agents` gives a `curl` command that fetches the skill for agents other than Claude Code, so that path no longer needs a clone of the repository.

## Considered options

- Have the binary install the skill, with a command such as `pairtty skill install`. Each agent keeps skills in its own directory and Claude Code takes the skill from the plugin, so the command would need a table of agents to keep up to date. The plugin command and one `curl` cover the same ground with nothing to maintain.
- Repeat the plugin command under each install heading in the README. Four copies drift apart, and one link to the next section does not.

## Consequences

- The Homebrew formula is written by the tap's own script and still says nothing after it installs. A `caveats` line there is a change in the tap's repository.
- The `curl` command reads the skill from `main`, so a user can get a skill that is newer than their binary. The skill tells the agent to give the install command when the binary is missing.
