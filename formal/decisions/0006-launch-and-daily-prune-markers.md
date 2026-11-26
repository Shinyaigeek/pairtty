---
id: 0006
title: Two shows at once open at most one viewer pane; two daily prunes at once are harmless
status: proposed
date: 2026-11-26
supersedes:
governs:
  - packages/cli/src/panes.ts
  - packages/store/src/prune.ts
checks:
  - tlc tla/LaunchMarker/LaunchMarker.tla tla/LaunchMarker/Write.cfg violates AtMostOneLaunch
  - tlc tla/LaunchMarker/LaunchMarker.tla tla/LaunchMarker/Age.cfg violates AtMostOneLaunch
  - tlc tla/LaunchMarker/LaunchMarker.tla tla/LaunchMarker/ClaimRemoves.cfg violates AtMostOneLaunch
  - tlc tla/LaunchMarker/LaunchMarker.tla tla/LaunchMarker/Claim.cfg holds TypeOK AtMostOneLaunch
  - tlc tla/DailyPrune/DailyPrune.tla tla/DailyPrune/Marker.cfg violates AtMostOnePrune
  - tlc tla/DailyPrune/DailyPrune.tla tla/DailyPrune/Twice.cfg holds TypeOK NoFailure SameEnd
  - tlc tla/DailyPrune/DailyPrune.tla tla/DailyPrune/NoForce.cfg violates NoFailure
---

# 0006. Two shows at once open at most one viewer pane; two daily prunes at once are harmless

## Context

`pairtty show` and the MCP server's `render_ui` both call `showSource`. Two of them can run at once: an agent's parallel tool calls, or the CLI beside the MCP server. Each one can do two things that are meant to happen once.

- `openViewer` opens a viewer pane when no viewer shows the session. It reads `<session>/viewer-launch`, and reports "starting" when the time in it is less than `LAUNCH_GRACE_MS` ago. Otherwise it writes the time, splits a pane, and removes the marker if the split failed.
- `claimDailyPrune` stats `~/.pairtty/last-prune`, skips when it is less than a day old, and otherwise writes it and spawns `pairtty prune`.

Both read and then write. TLC finds the expected counterexamples:

- `LaunchMarker/Write.cfg`, 7 states. Two shows read no marker, both write it, and both split. The user gets two viewer panes for one session.
- `DailyPrune/Marker.cfg`, 5 states. Two shows stat an old marker, both write it, and both spawn a prune.

## Decision

To be decided.

## Rejected designs

`Write.cfg` and `Marker.cfg` model the code before this record, with the traces under Context.

## Model and code

To be written.

## Consequences

To be written.
