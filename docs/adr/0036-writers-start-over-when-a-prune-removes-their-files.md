# A writer starts its call over when a prune removes its files

`pairtty prune` removes a session that has been idle past the cutoff. It lists the session again just before, but an agent, the viewer or a consumer can start writing to the session after that second look. The prune then removed the directory, `claims/`, the log or the writer's own tmp file between two of the writer's syscalls, and the next syscall threw ENOENT. The user saw `pairtty show` fail, a comment from the viewer fail, or `pairtty feedback` and `await_feedback` fail.

`saveDoc` and `appendFeedback` now start over from their `mkdir` when a syscall finds its path gone. A take treats ENOENT on its claim tmp or its link the way it treats EEXIST: it reads the log again. It opens the log before it reads the log's size, and a log that is gone reads as no feedback. `formal/decisions/0003-prune-under-live-writers.md` holds the model and the tests.

## Consequences

- A writer that starts over recreates the session directory, so the session it writes to survives the prune. Its files are fresh, and the next prune keeps them.
- A prune can still remove `meta.json` that an agent wrote after the second look, while the agent's new doc stays. The next `saveDoc` writes `meta.json` again.
- Feedback the user sends after the second look and before the prune removes the log is lost, and a doc the agent replaces in that window is removed. Record 0003 keeps both as open holes.
