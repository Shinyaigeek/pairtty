# Feedback is claimed with link(2), not under a lock broken by its age

`takeFeedback` guarded the cursor with `cursor.lock` and removed a lock older than two seconds, so that a consumer killed inside the lock could not block every later one. A lock that is old is not a lock whose holder is gone: a holder suspended or swapped out between reading the cursor and writing it had its lock removed, the next consumer read the same cursor, and one feedback item reached two agents. Two waiters that both saw a dead holder's lock as stale had the same result, because the second removal deleted the lock the first had just taken. Consumers now claim the range they read by creating `claims/<start offset>` with `link(2)`, which fails when another consumer claimed from that offset first; the end of the claim with the largest start is where the next one begins. There is no lock left to break. `formal/decisions/0001-feedback-is-claimed-once-by-its-start-offset.md` holds the model, the rejected design and the tests.

## Considered options

Breaking a lock only when its holder's pid is dead removes the stall case but not the two waiters: both see the dead pid, and the second removes the first one's fresh lock. Removing a lock only if it is still the one inspected needs a compare-and-delete, which a path-based lock does not have. `flock(2)` is released when its holder dies, but Bun has no binding for it short of FFI.

## Consequences

- A session gets one small file per take under `claims/`. `clearSession` and `pairtty prune` remove the directory with the session's feedback.
- A session an older pairtty left with a `cursor` file keeps its place: with no claims yet, the cursor file says where the next claim starts.
- A consumer killed after its claim and before it prints or answers still loses that batch. The record keeps this as a known hole (`ClaimCrashLoses.cfg`).
- For as long as an MCP server from before claims/ keeps running after an update, it and the new binary disagree. Its `clear_ui` removes the log but not `claims/`, so a consumer that finds the log shorter than the last claim removes `claims/` and the cursor and starts from the top, as the old cursor did. Its `await_feedback` uses the old cursor and can hand out an item a new consumer also took. Both end when the MCP server restarts.
