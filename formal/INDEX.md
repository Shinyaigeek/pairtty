# Decision records

Written by `bun run formal index`; do not edit by hand. Some invariants hold only under conditions the record states, so read the record.

| Id | Decision | Status | Holds | Counterexample found |
| --- | --- | --- | --- | --- |
| [0001](decisions/0001-feedback-is-claimed-once-by-its-start-offset.md) | A feedback item reaches one agent once; consumers claim a range by its start offset instead of breaking a lock by its age | proposed | `AtMostOnce` `NoLoss` `InOrder` | `AtMostOnce` `NoLoss` |
