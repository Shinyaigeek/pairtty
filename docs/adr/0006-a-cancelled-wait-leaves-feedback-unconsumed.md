# A cancelled wait leaves feedback unconsumed

An answer that the MCP server consumes for a client that no longer listens is lost, because the user will not send it again. So when stdin closes or `notifications/cancelled` arrives, `await_feedback` stops waiting. A cancelled call gets no reply.

Consuming first and dropping the reply on cancel would lose the item, and the first version of this fix did that. `waitFeedback` now peeks at the log, yields to the event loop so that a cancel already in stdin gets read, checks the signal, and only then consumes. After that, only synchronous code runs before the reply is written.

## Consequences

A cancel written after the reply has left the server can still cross it, and a client that ignores that reply loses the item. Closing this would take an acknowledgement step in the protocol, so we leave it open. A client that closes stdin right after its request gets a "stopped waiting" reply, and the answer stays queued for the next call.
