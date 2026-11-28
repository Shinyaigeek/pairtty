---------------------------- MODULE FeedbackClear ----------------------------
(*
  clearSession against a consumer taking feedback (packages/store/src/feedback/feedback.repository.ts).

  Consumers claim as decided in record 0001: read the last claim's end and the
  lines after it, mkdir claims/, then link claims/<start>. The viewer appends
  lines. An agent clears the session (`pairtty clear`, MCP clear_ui).

  Design = "delete"   today's clearSession: rm feedback.jsonl, then rm -r claims/.
                      A new log starts at offset 0.
  Design = "discard"  clearSession claims every pending line the way a consumer
                      does, and hands them to nobody. The log and claims/ stay.

  Items are numbered 1..MaxItems in the order the viewer sends them; `log` holds
  the numbers in feedback.jsonl, so offsets are positions in `log`.
*)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Consumers, MaxItems, Design

VARIABLES
  log,        \* item numbers in feedback.jsonl
  sent,       \* items the viewer has sent
  claims,     \* set of <<start, end>> under claims/
  dir,        \* claims/ exists
  pc,         \* per consumer, and for the clearer under "Clearer"
  from, upto, \* the range a consumer or the clearer read
  got,        \* the items in that range, as read
  delivered,  \* delivered[i]: how many times item i reached an agent
  cleared,    \* items a clear removed before anyone took them
  failed      \* a takeFeedback call threw

vars == <<log, sent, claims, dir, pc, from, upto, got, delivered, cleared, failed>>

Clearer == "clearer"
Actors == Consumers \cup {Clearer}
Items == 1..MaxItems
Offsets == 0..MaxItems

Last == IF claims = {} THEN 0
        ELSE CHOOSE e \in Offsets : \E s \in Offsets :
               /\ <<s, e>> \in claims
               /\ \A c \in claims : c[1] <= s

Range(a) == got[a]
Pending == {log[k] : k \in (Last + 1)..Len(log)}

TypeOK ==
  /\ sent \in Offsets
  /\ claims \subseteq Offsets \X Offsets
  /\ dir \in BOOLEAN
  /\ delivered \in [Items -> Nat]
  /\ cleared \subseteq Items
  /\ failed \in BOOLEAN

Init ==
  /\ log = <<>>
  /\ sent = 0
  /\ claims = {}
  /\ dir = FALSE
  /\ pc = [a \in Actors |-> "idle"]
  /\ from = [a \in Actors |-> 0]
  /\ upto = [a \in Actors |-> 0]
  /\ got = [a \in Actors |-> {}]
  /\ delivered = [i \in Items |-> 0]
  /\ cleared = {}
  /\ failed = FALSE

Send ==
  /\ sent < MaxItems
  /\ sent' = sent + 1
  /\ log' = Append(log, sent + 1)
  /\ UNCHANGED <<claims, dir, pc, from, upto, got, delivered, cleared, failed>>

\* taken(ch) and readNewFeedback. The clearer under "discard" reads the same way.
Read(a) ==
  /\ pc[a] = "idle" /\ Last < Len(log)
  /\ a = Clearer => Design = "discard"
  /\ from' = [from EXCEPT ![a] = Last]
  /\ upto' = [upto EXCEPT ![a] = Len(log)]
  /\ got' = [got EXCEPT ![a] = {log[k] : k \in (Last + 1)..Len(log)}]
  /\ pc' = [pc EXCEPT ![a] = "mkdir"]
  /\ UNCHANGED <<log, sent, claims, dir, delivered, cleared, failed>>

\* mkdirSync(ch.claims, { recursive: true }).
Mkdir(a) ==
  /\ pc[a] = "mkdir"
  /\ dir' = TRUE /\ pc' = [pc EXCEPT ![a] = "link"]
  /\ UNCHANGED <<log, sent, claims, from, upto, got, delivered, cleared, failed>>

\* linkSync(tmp, claims/<from>): EEXIST reads again, ENOENT throws.
Link(a) ==
  /\ pc[a] = "link"
  /\ CASE ~dir ->
            /\ failed' = TRUE /\ pc' = [pc EXCEPT ![a] = "idle"] /\ UNCHANGED <<claims, delivered, cleared>>
       [] \E e \in Offsets : <<from[a], e>> \in claims ->
            /\ pc' = [pc EXCEPT ![a] = "idle"] /\ UNCHANGED <<claims, delivered, cleared, failed>>
       [] OTHER ->
            /\ claims' = claims \cup {<<from[a], upto[a]>>}
            /\ pc' = [pc EXCEPT ![a] = "idle"]
            /\ UNCHANGED failed
            /\ IF a = Clearer
                 THEN /\ cleared' = cleared \cup Range(a) /\ UNCHANGED delivered
                 ELSE /\ delivered' = [i \in Items |-> IF i \in Range(a) THEN delivered[i] + 1 ELSE delivered[i]]
                      /\ UNCHANGED cleared
  /\ UNCHANGED <<log, sent, dir, from, upto, got>>

\* Design "delete": rmSync(ch.feedback).
RemoveLog ==
  /\ Design = "delete" /\ pc[Clearer] = "idle"
  /\ cleared' = cleared \cup Pending
  /\ log' = <<>>
  /\ pc' = [pc EXCEPT ![Clearer] = "rmclaims"]
  /\ UNCHANGED <<sent, claims, dir, from, upto, got, delivered, failed>>

\* Design "delete": rmSync(ch.claims, { recursive: true }).
RemoveClaims ==
  /\ Design = "delete" /\ pc[Clearer] = "rmclaims"
  /\ claims' = {} /\ dir' = FALSE
  /\ pc' = [pc EXCEPT ![Clearer] = "idle"]
  /\ UNCHANGED <<log, sent, from, upto, got, delivered, cleared, failed>>

Next ==
  \/ Send \/ RemoveLog \/ RemoveClaims
  \/ \E a \in Actors : Read(a) \/ Mkdir(a) \/ Link(a)

Spec == Init /\ [][Next]_vars

\* An item in flight: read by an actor that has not claimed it yet.
InFlight(i) == \E a \in Actors : pc[a] \in {"mkdir", "link"} /\ i \in Range(a)

AtMostOnce == \A i \in Items : delivered[i] <= 1

\* Once no clear is running, every item the viewer sent reached an agent, was
\* cleared, or is still waiting to be taken.
NoLoss ==
  pc[Clearer] = "idle" =>
    \A i \in 1..sent : delivered[i] >= 1 \/ i \in cleared \/ i \in Pending \/ InFlight(i)

\* takeFeedback never throws because a clear ran beside it.
NoFailure == ~failed
=============================================================================
