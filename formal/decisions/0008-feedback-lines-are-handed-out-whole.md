---
id: 0008
title: A consumer hands out only whole feedback lines, once each; it reads the last claim before the log's size
status: accepted
date: 2026-11-26
supersedes:
governs:
  - packages/store/src/feedback/feedback.repository.ts
checks:
  - tlc tla/FeedbackLines/FeedbackLines.tla tla/FeedbackLines/StatFirst.cfg violates AtMostOnce
  - tlc tla/FeedbackLines/FeedbackLines.tla tla/FeedbackLines/TakenFirst.cfg holds TypeOK WholeLines NoLoss AtMostOnce
  - tlc tla/FeedbackLines/FeedbackLines.tla tla/FeedbackLines/ToEnd.cfg violates WholeLines
  - tlc tla/FeedbackLines/FeedbackLines.tla tla/FeedbackLines/Interleaved.cfg violates NoLoss
  - bun packages/store/test/feedback.lines.test.ts :: AtMostOnce holds: a consumer that read the log's size before another consumer claimed newer feedback does not hand an item out twice
  - bun packages/store/test/feedback.lines.test.ts :: WholeLines holds: a line that reached the log only in part is not taken until its newline arrives
  - bun packages/store/test/feedback.lines.test.ts :: NoLoss holds: a malformed line is skipped with one warning and does not hold back the lines after it
  - bun packages/store/test/feedback.lines.test.ts :: WholeLines holds: two viewers appending large lines to one session at once leave every line whole
---

# 0008. A consumer hands out only whole feedback lines, once each

## Context

The viewer appends one JSON line per item to `feedback.jsonl` with `appendFileSync`. A consumer (`pairtty feedback`, the MCP server's `await_feedback`, a clear) can read the file while a line is still reaching it, so it keeps only the bytes up to the last newline and claims through there (record 0001).

`readNewFeedback` reads the file's size with `statSync`, then the end of the last claim with `taken(ch)`. When the last claim ends past that size, it decides an older pairtty removed the log: it starts over from offset 0 and removes `claims/`. That path came with the fix for an MCP server still running from before claims/ existed.

TLC finds the hole in `StatFirst.cfg` in 10 states. The viewer sends item 1. Consumer 1 reads the size, which ends after item 1. The viewer sends item 2. Consumer 2 takes items 1 and 2 and claims `claims/0` up to the end of item 2. Consumer 1 now reads that claim's end, which is past the size it read, so it starts over: it removes `claims/`, links `claims/0` up to the end of item 1, and hands item 1 out again. Item 2 is now past the last claim, so the next take hands it out a second time too.

The first test in `feedback.lines.test.ts` drives these steps through the real `takeFeedback`. It runs the second consumer and the user's second item inside the first consumer's `readdirSync` of `claims/`, which comes after its `statSync`. On the code before the fix, the agents received `["one", "two", "one", "two"]`.

## Decision

`readNewFeedback` reads the last claim's end before the size. A claim never ends past the size of the file at the moment it was made, and the file only grows, so a size read after the claim is never smaller. Only a log an older pairtty really removed starts over (ADR 0039).

| Property     | Where it is guaranteed                                                       | Result                                |
| ------------ | ---------------------------------------------------------------------------- | ------------------------------------- |
| `WholeLines` | A claim ends at the last newline read, never at the size                     | Holds                                 |
| `NoLoss`     | A line still being written lies past the claim and is taken once it is whole | Holds while appends do not interleave |
| `AtMostOnce` | `taken` before `statSync`: the start-over path is not reached by a race      | Holds; today's order violates it      |

`TakenFirst.cfg` checks two consumers and three items written in two pieces each, the second of which does not parse.

## Rejected designs

- **`statSync` before `taken`** (`StatFirst.cfg`, today's code) violates `AtMostOnce`. The trace is under Context.
- **Claiming up to the size read** (`ToEnd.cfg`) violates `WholeLines` in 5 states: the viewer writes the first piece of a line, a consumer reads and claims through it, and the rest of the line later reads as a malformed line of its own.

`Interleaved.cfg` violates `NoLoss` in 7 states: when a second appender's write lands inside a line, both lines are garbled and skipped. It is not a design anyone proposed; it is the assumption the decision rests on.

## Model and code

| Model action | Code                                                                                |
| ------------ | ----------------------------------------------------------------------------------- |
| `Write`      | one `write(2)` of `appendFeedback`'s `appendFileSync`; the last carries the newline |
| `Taken`      | `taken(ch)`: `readdirSync(ch.claims)` and the read of the largest claim             |
| `Stat`       | `statSync(ch.feedback).size`                                                        |
| `Decide`     | the read of `[from, size)`, `buf.lastIndexOf(0x0a)`, and `parseFeedback` per line   |
| `Remove`     | `rmSync(ch.claims)` and `rmSync(ch.cursor)` when `restart`                          |
| `Link`       | `linkSync(tmp, join(ch.claims, String(seen.from)))`; EEXIST reads again             |

Offsets count tokens, not bytes, and one item is one writer. The bytes below a size once read never change, because the log is only appended to, so the model reads them in the same step as the second of `taken` and `statSync`. Today's code calls `taken` twice, once for `restart` and once for `from`; the model reads it once, and the race needs only the first call. The model leaves out a log an older pairtty removes, the one case the start-over path is for, and `clearSession`, which claims like a consumer (record 0002).

`NoLoss` rests on `Exclusive`: one appender's write never lands inside another's line. `appendFileSync` opens with `O_APPEND` and writes the line in one `write(2)` (strace of Bun 1.4.5 appending a 20 KB line shows one write of 20001 bytes); on a local Linux file system the kernel holds the inode lock for the whole write (from the kernel's design, not tested here beyond the test below), so another appender's write lands before or after it, while a reader can still see it in part. A short write (a full disk, a signal) would split a line in two writes, which `Interleaved.cfg` shows garbles both lines. The last test runs two processes that each append 200 lines of 20 KB at once and checks every line arrives whole; with `appendFeedback` changed to write each line in two calls, it failed in three runs out of three.

Reverting the fix line by line: putting `statSync` back before `taken` fails the `AtMostOnce` test. Claiming to the end of the buffer instead of the last newline fails the partial-line test. The other three tests passed before the fix; they tie properties the code already kept.

## Consequences

- A line an agent receives is always whole, and a line still being written is left for the next take.
- A malformed line is claimed with the lines around it and never read by a consumer again. `peekFeedbackQuietly` and `takeFeedback(ch, false)` read it again on every call; each process warns about it once.
- Open hole, not modeled: two consumers that both find a log an older pairtty removed both remove `claims/`, and both can link `claims/0`. Reading the code, the second removal deletes the first consumer's claim. It is reached only while an MCP server from before claims/ still runs, so it is left as it is.
- Revisit `Exclusive` if the log moves to a file system without atomic `O_APPEND` writes, such as NFS, or if `appendFeedback` stops writing a line in one call.
