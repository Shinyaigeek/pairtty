---------------------------- MODULE FeedbackLines ----------------------------
(*
  Lines of feedback.jsonl reaching the file in pieces, against consumers
  reading it (packages/store/src/feedback/feedback.repository.ts).

  Each writer is one viewer sending one item. appendFeedback appends the
  item's JSON line with appendFileSync; the line may reach the file in Chunks
  writes, the last one carrying the newline, and a reader can see the file
  between them. Exclusive = TRUE when no other appender's write lands inside a
  line (O_APPEND under the inode lock, one write(2) per line); FALSE when one
  can.

  A consumer reads the end of the last claim (`taken`), the file's size
  (`statSync`), and the bytes in between, keeps the lines up to the last
  newline, and claims that range with link(2) on claims/<start> (record 0001).
  It hands out each line that parses and skips the others.

  Design = "statfirst"  today's readNewFeedback: statSync, then taken. A last
                        claim past that size makes it start over from 0 and
                        remove claims/ (the path for a log an older pairtty
                        removed).
  Design = "takenfirst" taken, then statSync. A claim never ends past the
                        size read after it, so the start-over path is taken
                        only when the log really shrank.
  Design = "toend"      takenfirst, but the claim runs to the size read
                        instead of the last newline.

  The log is a sequence of tokens <<item, k>>: the k-th piece of the item's
  line; k = Chunks carries the newline. Items in Bad are written whole but do
  not parse (a malformed line). Offsets count tokens, not bytes.
*)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Items, Bad, Chunks, Consumers, Design, Exclusive

VARIABLES
  log,        \* the tokens in feedback.jsonl
  wrote,      \* wrote[i]: how many pieces of item i's line are in the file
  claims,     \* set of <<start, end>> under claims/
  pc,         \* per consumer
  size,       \* the size a consumer read
  last,       \* the last claim's end a consumer read
  from, upto, \* the range a consumer is about to claim
  restart,    \* the consumer is starting over and will remove claims/
  got,        \* the items in that range that parse
  delivered   \* delivered[i]: how many times item i reached an agent

vars == <<log, wrote, claims, pc, size, last, from, upto, restart, got, delivered>>

MaxLen == Cardinality(Items) * Chunks
Offsets == 0..MaxLen

Last == IF claims = {} THEN 0
        ELSE CHOOSE e \in Offsets : \E s \in Offsets :
               /\ <<s, e>> \in claims
               /\ \A c \in claims : c[1] <= s

IsNewline(q) == log[q][2] = Chunks

\* The items whose whole line lies in (a, b]: the Chunks pieces of one item,
\* in order, between two newlines (or the start of the range).
Whole(a, b) ==
  {i \in Items :
     \E q \in (a + 1)..b :
       /\ log[q] = <<i, Chunks>>
       /\ q - Chunks >= a
       /\ (q - Chunks = a \/ IsNewline(q - Chunks))
       /\ \A k \in 1..Chunks : log[q - Chunks + k] = <<i, k>>}

\* The offset just past the last newline in (a, b], or a when there is none.
LastNewline(a, b) ==
  IF \E q \in (a + 1)..b : IsNewline(q)
    THEN CHOOSE q \in (a + 1)..b : IsNewline(q) /\ \A r \in (q + 1)..b : ~IsNewline(r)
    ELSE a

NewlineAt(i) == CHOOSE q \in 1..Len(log) : log[q] = <<i, Chunks>>

TypeOK ==
  /\ Len(log) <= MaxLen
  /\ wrote \in [Items -> 0..Chunks]
  /\ claims \subseteq Offsets \X Offsets
  /\ delivered \in [Items -> Nat]

Init ==
  /\ log = <<>>
  /\ wrote = [i \in Items |-> 0]
  /\ claims = {}
  /\ pc = [c \in Consumers |-> "idle"]
  /\ size = [c \in Consumers |-> 0]
  /\ last = [c \in Consumers |-> 0]
  /\ from = [c \in Consumers |-> 0]
  /\ upto = [c \in Consumers |-> 0]
  /\ restart = [c \in Consumers |-> FALSE]
  /\ got = [c \in Consumers |-> {}]
  /\ delivered = [i \in Items |-> 0]

\* One write of appendFileSync's line for item i.
Write(i) ==
  /\ wrote[i] < Chunks
  /\ Exclusive => \A j \in Items \ {i} : wrote[j] \in {0, Chunks}
  /\ log' = Append(log, <<i, wrote[i] + 1>>)
  /\ wrote' = [wrote EXCEPT ![i] = @ + 1]
  /\ UNCHANGED <<claims, pc, size, last, from, upto, restart, got, delivered>>

\* With the size and the last claim's end both read, decide the range.
Decide(c, sz, lst) ==
  LET rs == lst > sz
      f == IF rs THEN 0 ELSE lst
      e == IF Design = "toend" THEN sz ELSE LastNewline(f, sz)
  IN IF f >= sz \/ e = f
       THEN /\ pc' = [pc EXCEPT ![c] = "idle"]
            /\ UNCHANGED <<from, upto, restart, got>>
       ELSE /\ from' = [from EXCEPT ![c] = f]
            /\ upto' = [upto EXCEPT ![c] = e]
            /\ restart' = [restart EXCEPT ![c] = rs]
            /\ got' = [got EXCEPT ![c] = Whole(f, e) \ Bad]
            /\ pc' = [pc EXCEPT ![c] = IF rs THEN "remove" ELSE "link"]

\* statSync(ch.feedback).size
Stat(c) ==
  /\ \/ Design = "statfirst" /\ pc[c] = "idle"
     \/ Design # "statfirst" /\ pc[c] = "stat"
  /\ size' = [size EXCEPT ![c] = Len(log)]
  /\ IF Design = "statfirst"
       THEN /\ pc' = [pc EXCEPT ![c] = "taken"]
            /\ UNCHANGED <<from, upto, restart, got>>
       ELSE Decide(c, Len(log), last[c])
  /\ UNCHANGED <<log, wrote, claims, last, delivered>>

\* taken(ch): the end of the claim with the largest start.
Taken(c) ==
  /\ \/ Design = "statfirst" /\ pc[c] = "taken"
     \/ Design # "statfirst" /\ pc[c] = "idle"
  /\ last' = [last EXCEPT ![c] = Last]
  /\ IF Design = "statfirst"
       THEN Decide(c, size[c], Last)
       ELSE /\ pc' = [pc EXCEPT ![c] = "stat"]
            /\ UNCHANGED <<from, upto, restart, got>>
  /\ UNCHANGED <<log, wrote, claims, size, delivered>>

\* Starting over: rmSync(ch.claims) and rmSync(ch.cursor).
Remove(c) ==
  /\ pc[c] = "remove"
  /\ claims' = {}
  /\ pc' = [pc EXCEPT ![c] = "link"]
  /\ UNCHANGED <<log, wrote, size, last, from, upto, restart, got, delivered>>

\* linkSync(tmp, claims/<from>): EEXIST reads again.
Link(c) ==
  /\ pc[c] = "link"
  /\ pc' = [pc EXCEPT ![c] = "idle"]
  /\ IF \E e \in Offsets : <<from[c], e>> \in claims
       THEN UNCHANGED <<claims, delivered>>
       ELSE /\ claims' = claims \cup {<<from[c], upto[c]>>}
            /\ delivered' = [i \in Items |-> IF i \in got[c] THEN delivered[i] + 1 ELSE delivered[i]]
  /\ UNCHANGED <<log, wrote, size, last, from, upto, restart, got>>

Next ==
  \/ \E i \in Items : Write(i)
  \/ \E c \in Consumers : Stat(c) \/ Taken(c) \/ Remove(c) \/ Link(c)

Spec == Init /\ [][Next]_vars

InFlight(i) == \E c \in Consumers : pc[c] \in {"remove", "link"} /\ i \in got[c]

\* Every claim ends just past a newline: no consumer takes part of a line.
WholeLines == \A cl \in claims : cl[2] = 0 \/ IsNewline(cl[2])

\* Every item whose line is in the file and parses reached an agent, is past
\* the last claim, or is in a consumer's hands. A malformed line does not
\* count, and does not hold back the lines after it.
NoLoss ==
  \A i \in Items \ Bad :
    wrote[i] = Chunks => delivered[i] >= 1 \/ NewlineAt(i) > Last \/ InFlight(i)

AtMostOnce == \A i \in Items : delivered[i] <= 1
=============================================================================
