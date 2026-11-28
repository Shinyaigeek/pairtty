---------------------------- MODULE FeedbackClaim ----------------------------
(*
  Consumers taking feedback from one session's append-only log.

  `takeFeedback` in packages/store/src/feedback/feedback.repository.ts: the viewer appends lines to
  feedback.jsonl, and every consumer (`pairtty feedback`, the MCP server's
  await_feedback) claims the lines past the cursor and hands them to its agent.
  Offsets are counted in items, not bytes.

  Design = "age"   today's code. A lock file made with O_EXCL guards the cursor.
                   A waiter that finds the lock older than STALE_LOCK_MS removes
                   it, and the holder removes the lock path when it is done,
                   whoever's lock is there by then. `Age` stands for the two
                   seconds passing: the holder died, or stalled (suspended,
                   swapped out) between two syscalls.
  Design = "claim" no lock. A consumer reads the end of the last claim, then
                   claims the range from there by creating claims/<start> with
                   link(2), which fails when that name exists.

  Crash = TRUE lets a consumer die at any step. A new process takes its place.
*)
EXTENDS Naturals, FiniteSets

CONSTANTS Consumers, MaxItems, Design, Crash

VARIABLES
  logLen,     \* items in feedback.jsonl
  lock,       \* "age": the consumer whose lock file is at the path, or None
  aged,       \* "age": the lock at the path is older than STALE_LOCK_MS
  cursor,     \* "age": the cursor file
  claims,     \* "claim": the set of <<start, end>> under claims/
  pc,
  from, upto, \* the range a consumer read
  delivered   \* delivered[i]: how many times item i reached an agent

vars == <<logLen, lock, aged, cursor, claims, pc, from, upto, delivered>>

None == "none"
Items == 1..MaxItems
Offsets == 0..MaxItems

\* The end of the claim with the largest start: where the next claim begins.
Last == IF claims = {} THEN 0
        ELSE CHOOSE e \in Offsets : \E s \in Offsets :
               /\ <<s, e>> \in claims
               /\ \A c \in claims : c[1] <= s

TypeOK ==
  /\ logLen \in Offsets
  /\ lock \in Consumers \cup {None}
  /\ aged \in BOOLEAN
  /\ cursor \in Offsets
  /\ claims \subseteq Offsets \X Offsets
  /\ pc \in [Consumers -> {"idle", "stale", "read", "commit", "release", "link", "deliver"}]
  /\ from \in [Consumers -> Offsets]
  /\ upto \in [Consumers -> Offsets]
  /\ delivered \in [Items -> Nat]

Init ==
  /\ logLen = 0
  /\ lock = None
  /\ aged = FALSE
  /\ cursor = 0
  /\ claims = {}
  /\ pc = [c \in Consumers |-> "idle"]
  /\ from = [c \in Consumers |-> 0]
  /\ upto = [c \in Consumers |-> 0]
  /\ delivered = [i \in Items |-> 0]

\* The viewer appends one line.
Append ==
  /\ logLen < MaxItems
  /\ logLen' = logLen + 1
  /\ UNCHANGED <<lock, aged, cursor, claims, pc, from, upto, delivered>>

\* ---- Design "age" -------------------------------------------------------

\* writeFileSync(lock, "", { flag: "wx" }) succeeds.
Acquire(c) ==
  /\ Design = "age" /\ pc[c] = "idle" /\ lock = None
  /\ lock' = c /\ aged' = FALSE /\ pc' = [pc EXCEPT ![c] = "read"]
  /\ UNCHANGED <<logLen, cursor, claims, from, upto, delivered>>

\* The O_EXCL create fails and statSync shows the lock older than STALE_LOCK_MS.
SeeStale(c) ==
  /\ Design = "age" /\ pc[c] = "idle" /\ lock # None /\ aged
  /\ pc' = [pc EXCEPT ![c] = "stale"]
  /\ UNCHANGED <<logLen, lock, aged, cursor, claims, from, upto, delivered>>

\* rmSync(lock): removes whatever lock is at the path now.
Break(c) ==
  /\ Design = "age" /\ pc[c] = "stale"
  /\ lock' = None /\ aged' = FALSE /\ pc' = [pc EXCEPT ![c] = "idle"]
  /\ UNCHANGED <<logLen, cursor, claims, from, upto, delivered>>

\* Two seconds pass with the lock still at the path.
Age ==
  /\ Design = "age" /\ lock # None /\ ~aged
  /\ aged' = TRUE
  /\ UNCHANGED <<logLen, lock, cursor, claims, pc, from, upto, delivered>>

\* readNewFeedback under the lock: the cursor and the lines after it.
Read(c) ==
  /\ Design = "age" /\ pc[c] = "read"
  /\ from' = [from EXCEPT ![c] = cursor]
  /\ upto' = [upto EXCEPT ![c] = logLen]
  /\ pc' = [pc EXCEPT ![c] = "commit"]
  /\ UNCHANGED <<logLen, lock, aged, cursor, claims, delivered>>

\* atomicWrite(cursor, next).
Commit(c) ==
  /\ Design = "age" /\ pc[c] = "commit"
  /\ cursor' = upto[c] /\ pc' = [pc EXCEPT ![c] = "release"]
  /\ UNCHANGED <<logLen, lock, aged, claims, from, upto, delivered>>

\* rmSync(lock) in the finally block.
Release(c) ==
  /\ Design = "age" /\ pc[c] = "release"
  /\ lock' = None /\ aged' = FALSE /\ pc' = [pc EXCEPT ![c] = "deliver"]
  /\ UNCHANGED <<logLen, cursor, claims, from, upto, delivered>>

\* ---- Design "claim" -----------------------------------------------------

\* Read the last claim's end and the lines after it.
ReadClaim(c) ==
  /\ Design = "claim" /\ pc[c] = "idle" /\ Last < logLen
  /\ from' = [from EXCEPT ![c] = Last]
  /\ upto' = [upto EXCEPT ![c] = logLen]
  /\ pc' = [pc EXCEPT ![c] = "link"]
  /\ UNCHANGED <<logLen, lock, aged, cursor, claims, delivered>>

\* link(tmp, claims/<from>): fails with EEXIST when another consumer claimed from there.
Link(c) ==
  /\ Design = "claim" /\ pc[c] = "link"
  /\ IF \E e \in Offsets : <<from[c], e>> \in claims
       THEN /\ pc' = [pc EXCEPT ![c] = "idle"] /\ UNCHANGED claims
       ELSE /\ claims' = claims \cup {<<from[c], upto[c]>>}
            /\ pc' = [pc EXCEPT ![c] = "deliver"]
  /\ UNCHANGED <<logLen, lock, aged, cursor, from, upto, delivered>>

\* ---- Both ---------------------------------------------------------------

\* takeFeedback returns, and the CLI prints or the MCP server answers.
Deliver(c) ==
  /\ pc[c] = "deliver"
  /\ delivered' = [i \in Items |-> IF from[c] < i /\ i <= upto[c] THEN delivered[i] + 1 ELSE delivered[i]]
  /\ pc' = [pc EXCEPT ![c] = "idle"]
  /\ UNCHANGED <<logLen, lock, aged, cursor, claims, from, upto>>

\* The process dies; a new one starts in its place. A lock it held stays at the path.
Die(c) ==
  /\ Crash /\ pc[c] # "idle"
  /\ pc' = [pc EXCEPT ![c] = "idle"]
  /\ UNCHANGED <<logLen, lock, aged, cursor, claims, from, upto, delivered>>

Next ==
  \/ Append \/ Age
  \/ \E c \in Consumers :
       \/ Acquire(c) \/ SeeStale(c) \/ Break(c) \/ Read(c) \/ Commit(c) \/ Release(c)
       \/ ReadClaim(c) \/ Link(c) \/ Deliver(c) \/ Die(c)

Spec == Init /\ [][Next]_vars

\* No feedback item reaches an agent twice.
AtMostOnce == \A i \in Items : delivered[i] <= 1

\* The point where items stop being pending: the cursor, or the last claim's end.
Taken == IF Design = "age" THEN cursor ELSE Last

\* Every item before that point reached an agent or is on its way to one.
NoLoss ==
  \A i \in Items : i <= Taken =>
    \/ delivered[i] >= 1
    \/ \E c \in Consumers :
         /\ pc[c] \in {"release", "deliver"}
         /\ from[c] < i /\ i <= upto[c]
=============================================================================
