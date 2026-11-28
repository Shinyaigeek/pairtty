---------------------------- MODULE FeedbackCancel ----------------------------
(*
  One MCP await_feedback call that its client may cancel, next to a
  `pairtty feedback --wait` taking from the same session.

  The MCP server (packages/cli/src/mcp.command.ts) is one JavaScript thread. Code runs
  in tasks: reading a chunk of stdin, or a timer firing. A task runs to its end
  before the next one starts, and the promise callbacks it queued (microtasks)
  run right after it. So a cancel is seen only between tasks, or by a later
  line of the same chunk. Each server action below is one task, or one line of
  a chunk.

  `waitFeedback` (packages/store/src/feedback/feedback.repository.ts) peeks at the pending feedback.
  When it sees some and has an AbortSignal:

  Design = "sleep"    it sleeps 1 ms, checks the signal, and only then takes.
  Design = "nosleep"  it takes in the same task as the peek.

  The take is a whole claim, as record 0001 checks it: it hands out every
  pending item, and two takes never get the same item.

  LateCancel = FALSE  the client sends its cancel before the server starts the
                      peek that leads to its take.
  LateCancel = TRUE   the client may cancel at any time, also after the server
                      took the items and while its answer is on the way.

  The model counts items, not bytes.
*)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS MaxItems, Design, LateCancel

VARIABLES
  logLen,     \* items in feedback.jsonl
  last,       \* the end of the last claim: items up to it were handed out
  toServer,   \* lines on the MCP server's stdin, not yet read
  chunk,      \* lines left in the chunk the server is reading
  srv,        \* where the await_feedback call is
  aborted,    \* the call's AbortSignal
  queued,     \* a cancel was on stdin when the server began its 1 ms sleep
  got,        \* the items the call took
  onWire,     \* the answer, holding `got`, is on stdout
  client,     \* the MCP client's view of its call
  delivered   \* delivered[i]: how many times item i reached an agent

vars == <<logLen, last, toServer, chunk, srv, aborted, queued, got, onWire, client, delivered>>

Items == 1..MaxItems
Range(a, b) == {i \in Items : a < i /\ i <= b}

TypeOK ==
  /\ logLen \in 0..MaxItems
  /\ last \in 0..MaxItems
  /\ toServer \in Seq({"call", "cancel"}) /\ Len(toServer) <= 2
  /\ chunk \in 0..2
  /\ srv \in {"unread", "sleep", "poll", "settled", "done"}
  /\ aborted \in BOOLEAN
  /\ queued \in BOOLEAN
  /\ got \subseteq Items
  /\ onWire \in BOOLEAN
  /\ client \in {"idle", "waiting", "cancelled", "answered"}
  /\ delivered \in [Items -> Nat]

Init ==
  /\ logLen = 0
  /\ last = 0
  /\ toServer = <<>>
  /\ chunk = 0
  /\ srv = "unread"
  /\ aborted = FALSE
  /\ queued = FALSE
  /\ got = {}
  /\ onWire = FALSE
  /\ client = "idle"
  /\ delivered = [i \in Items |-> 0]

\* The viewer appends one line.
Send ==
  /\ logLen < MaxItems
  /\ logLen' = logLen + 1
  /\ UNCHANGED <<last, toServer, chunk, srv, aborted, queued, got, onWire, client, delivered>>

\* `pairtty feedback --wait` has no signal: it peeks, takes and prints in one task of its own process.
CliTake ==
  /\ last < logLen
  /\ last' = logLen
  /\ delivered' = [i \in Items |-> IF i \in Range(last, logLen) THEN delivered[i] + 1 ELSE delivered[i]]
  /\ UNCHANGED <<logLen, toServer, chunk, srv, aborted, queued, got, onWire, client>>

\* ---- the MCP client ------------------------------------------------------

SendCall ==
  /\ client = "idle"
  /\ toServer' = Append(toServer, "call") /\ client' = "waiting"
  /\ UNCHANGED <<logLen, last, chunk, srv, aborted, queued, got, onWire, delivered>>

\* notifications/cancelled. Without LateCancel, only before the server peeks for its take.
SendCancel ==
  /\ client = "waiting"
  /\ LateCancel \/ srv \in {"unread", "poll"}
  /\ toServer' = Append(toServer, "cancel") /\ client' = "cancelled"
  /\ UNCHANGED <<logLen, last, chunk, srv, aborted, queued, got, onWire, delivered>>

\* The client reads the answer. A client that cancelled the call ignores it, as MCP says it should.
Receive ==
  /\ onWire
  /\ delivered' = IF client = "waiting"
                    THEN [i \in Items |-> IF i \in got THEN delivered[i] + 1 ELSE delivered[i]]
                    ELSE delivered
  /\ client' = IF client = "waiting" THEN "answered" ELSE client
  /\ onWire' = FALSE
  /\ UNCHANGED <<logLen, last, toServer, chunk, srv, aborted, queued, got>>

\* ---- the MCP server ------------------------------------------------------

\* Take every pending item.
Take ==
  /\ got' = Range(last, logLen)
  /\ last' = logLen

\* The sync part of waitFeedback after a peek that saw items.
PeekSaw(rest) ==
  IF Design = "sleep"
    THEN /\ srv' = "sleep" /\ queued' = ("cancel" \in {rest[k] : k \in DOMAIN rest})
         /\ UNCHANGED <<last, got>>
    ELSE /\ Take /\ srv' = "settled" /\ UNCHANGED queued

\* The server reads one line of stdin. A new chunk starts only once the last
\* task's microtasks ran; it holds any number of the lines already sent.
ReadLine ==
  /\ toServer # <<>>
  /\ chunk = 0 => srv # "settled"
  /\ \E n \in IF chunk = 0 THEN 1..Len(toServer) ELSE {chunk} :
       /\ chunk' = n - 1
       /\ LET line == Head(toServer) IN
          IF line = "call"
            THEN IF last < logLen
                   THEN /\ PeekSaw(Tail(toServer))
                        /\ UNCHANGED aborted
                   ELSE /\ srv' = "poll"
                        /\ UNCHANGED <<last, got, aborted, queued>>
            \* inFlight.get(requestId)?.abort(): only a call still running is in the map.
            ELSE /\ aborted' = (aborted \/ srv \in {"sleep", "poll", "settled"})
                 /\ UNCHANGED <<srv, last, got, queued>>
  /\ toServer' = Tail(toServer)
  /\ UNCHANGED <<logLen, onWire, client, delivered>>

\* The 1 ms timer fires. A cancel that was on stdin when the sleep began was read
\* first: the event loop polls for input before it runs a timer.
WakeSleep ==
  /\ srv = "sleep" /\ chunk = 0
  /\ queued => aborted
  /\ IF aborted
       THEN /\ srv' = "settled" /\ got' = {} /\ UNCHANGED last
       ELSE IF last < logLen
              THEN /\ Take /\ srv' = "settled"
              \* Another consumer took them first: wait on, or the deadline passed.
              ELSE /\ srv' \in {"poll", "settled"} /\ got' = {} /\ UNCHANGED last
  /\ UNCHANGED <<logLen, toServer, chunk, aborted, queued, onWire, client, delivered>>

\* The 100 ms poll timer fires: check the signal, then peek.
WakePoll ==
  /\ srv = "poll" /\ chunk = 0
  /\ IF aborted
       THEN /\ srv' = "settled" /\ got' = {} /\ UNCHANGED <<last, queued>>
       ELSE IF last < logLen
              THEN PeekSaw(toServer)
              \* Nothing pending: wait on, or time out with no items.
              ELSE /\ srv' \in {"poll", "settled"} /\ got' = {} /\ UNCHANGED <<last, queued>>
  /\ UNCHANGED <<logLen, toServer, chunk, aborted, onWire, client, delivered>>

\* The microtasks after the task that settled the call: answer unless the call was cancelled.
Respond ==
  /\ srv = "settled" /\ chunk = 0
  /\ onWire' = ~aborted
  /\ srv' = "done"
  /\ UNCHANGED <<logLen, last, toServer, chunk, aborted, queued, got, client, delivered>>

Next ==
  \/ Send \/ CliTake
  \/ SendCall \/ SendCancel \/ Receive
  \/ ReadLine \/ WakeSleep \/ WakePoll \/ Respond

Spec == Init /\ [][Next]_vars

\* No feedback item reaches an agent twice.
AtMostOnce == \A i \in Items : delivered[i] <= 1

\* An item the call took is in its answer, on the way to a client that still wants it.
NoLossOnCancel ==
  \A i \in got :
    \/ delivered[i] >= 1
    \/ srv = "settled" /\ ~aborted
    \/ onWire /\ client = "waiting"
=============================================================================
