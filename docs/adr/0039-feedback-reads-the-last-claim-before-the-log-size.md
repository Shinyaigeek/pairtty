# Feedback reads the last claim before the log's size

`readNewFeedback` read the size of `feedback.jsonl` and then the end of the last claim. When the claim ended past that size, it took the log to have been removed by an older pairtty and started over from offset 0, removing `claims/`. Another consumer could claim newer lines between the two reads. The first consumer then saw a claim past the size it had read, started over, and handed out every item the second consumer had just taken a second time. It now reads the last claim first. A claim ends at most at the size of the log when it was made, and the log only grows, so a size read afterwards is never smaller, and only a log that really shrank starts over. `formal/decisions/0008-feedback-lines-are-handed-out-whole.md` holds the model and the tests.

## Consequences

- Two consumers taking from one session, such as `pairtty feedback --wait` and the MCP server's `await_feedback`, no longer both hand out the same item when the user sends feedback between them.
- Reading the code, the start-over path is still racy against itself: two consumers that both find a log an older pairtty removed both remove `claims/`. It is reached only while an MCP server from before claims/ still runs.
