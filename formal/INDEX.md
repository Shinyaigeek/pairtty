# Decision records

Written by `bun run formal index`; do not edit by hand. Some invariants hold only under conditions the record states, so read the record.

| Id | Decision | Status | Holds | Counterexample found |
| --- | --- | --- | --- | --- |
| [0001](decisions/0001-feedback-is-claimed-once-by-its-start-offset.md) | A feedback item reaches one agent once; consumers claim a range by its start offset instead of breaking a lock by its age | accepted | `AtMostOnce` `NoLoss` `InOrder` | `AtMostOnce` `NoLoss` |
| [0002](decisions/0002-clear-discards-feedback-by-claiming-it.md) | Clearing a session claims its pending feedback instead of deleting the log under a consumer | accepted | `AtMostOnce` `NoLoss` `NoFailure` | `NoLoss` `NoFailure` |
| [0003](decisions/0003-prune-under-live-writers.md) | A writer that finds its file or directory gone under a prune starts its call over instead of throwing | accepted | `NoFailure` `DrawnDocKept` | `NoFailure` `DrawnDocKept` `NoLoss` |
| [0004](decisions/0004-prune-plans-by-rules-that-protect-live-work.md) | A prune plan never touches a viewed session, never removes a running agent's or the caller's unread session whole, and removes only docs older than the cutoff | accepted | `ViewedUntouched` `RunningClaudeKept` `CallerWithUnreadKept` `UnreadDocKept` `OnlyOld` `WellFormed` `IdleGoes` |  |
| [0005](decisions/0005-a-viewer-owns-a-registry-file-no-other-process-writes.md) | A running viewer stays listed with the session it shows; a reader removes only a dead viewer's own file | accepted | `NoHiddenViewer` `NoGhostViewer` | `NoHiddenViewer` `NoGhostViewer` |
| [0006](decisions/0006-launch-and-daily-prune-markers.md) | Two shows at once open at most one viewer pane; two daily prunes at once are harmless | accepted | `AtMostOneLaunch` `NoFailure` `SameEnd` | `AtMostOneLaunch` `AtMostOnePrune` `NoFailure` |
| [0007](decisions/0007-docs-in-a-session.md) | A doc is written whole and listed in the order it was shown, a replace keeps its id and createdAt, and a show beside a clear does not fail | accepted | `NoTornRead` `NoFailure` `NewestLast` `ReplaceKeepsIdentity` `ReplaceNeverAdds` `RefusesMissing` `ClearRemovesAll` | `NoTornRead` `NoFailure` `ClearIsFinal` |
| [0008](decisions/0008-feedback-lines-are-handed-out-whole.md) | A consumer hands out only whole feedback lines, once each; it reads the last claim before the log's size | accepted | `WholeLines` `NoLoss` `AtMostOnce` | `AtMostOnce` `WholeLines` `NoLoss` |
| [0009](decisions/0009-a-cancelled-wait-takes-nothing.md) | A cancelled await_feedback takes nothing; the wait sleeps 1 ms between its peek and its take so a queued cancel is read first | accepted | `AtMostOnce` `NoLossOnCancel` | `NoLossOnCancel` |
| [0010](decisions/0010-an-agent-session-is-named-after-its-pane.md) | An agent's CLI and MCP server name their session after the first pane variable they see; agents in different panes can still share a session | accepted | `Distinct` | `Distinct` |
