# Clearing a session claims its pending feedback instead of deleting the log

`clearSession` removed `feedback.jsonl` and `claims/`, so the log started over at offset 0. A consumer that had read the old log and was about to link its claim did not see that. If it linked after the clear, it recreated a claim ending past the new log's end, and the feedback the user sent next lay before that end, so no take returned it. If the clear removed `claims/` between the consumer's `mkdirSync` and its `linkSync`, the take threw ENOENT out of `pairtty feedback` or `await_feedback`. `clearSession` now claims the pending feedback the way a consumer does and hands it to nobody, and leaves the log and `claims/` in place. A consumer taking at the same moment either claimed the lines first or finds them claimed and reads on. `formal/decisions/0002-clear-discards-feedback-by-claiming-it.md` holds the model and the tests.

## Consequences

- `feedback.jsonl` and `claims/` are no longer removed by a clear; `pairtty prune` removes them with an idle session. A session that is cleared often keeps a log of everything ever sent to it until then.
- A `cursor` file an older pairtty left is no longer removed by a clear, because with no claims it is still what says where the pending feedback starts.
