# A lock file makes feedback delivery once-only

The README promises that each feedback item is delivered once, but two processes could read the same cursor and both deliver an item. In a test with 8 blocked `feedback --wait` processes, this happened in 14 of 15 rounds. A read that consumes items now holds `<session>/cursor.lock` while it reads and advances the cursor. The lock file is created with an exclusive open, and a lock older than 2 seconds counts as left by a dead process. There is still no daemon, so the filesystem stays the only bus.

## Considered options

- **`flock`.** `node:fs` has no `flock`, so it would take FFI or a native dependency.
- **A claim file for each cursor offset.** A crash between the claim and the cursor write needs the same stale-file recovery, so it gains nothing over one lock file.
- **Checking a pid in the lock instead of its age.** A reused pid could block a session forever. The age check recovers in about 2 seconds in every case.

## Consequences

Checking the lock's age and removing the lock are two steps. If a holder crashes and two readers then race through those steps, one item can reach two readers. We accept this because it takes a crash inside a few milliseconds of work plus concurrent readers. The README lists it under Limits.
