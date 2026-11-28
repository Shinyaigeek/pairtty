------------------------------ MODULE PruneLive ------------------------------
(*
  `pairtty prune` removing an idle session while other processes write to it
  (packages/store/src/prune, and the doc and feedback repositories beside it).

  The pruner has already planned to remove the session whole: every file in it
  was older than the cutoff. removeOwnFiles lists the session again, gives up
  if anything in it is fresh, and otherwise removes the listed doc,
  feedback.jsonl, meta.json and claims/, then every *.<pid>.<ms>.tmp in docs/
  and in the session directory, then rmdirs docs/ and the directory.

  Beside it, one call by each of Writers:
    Agent     saveDoc: mkdir -p docs/, write meta.json's tmp and rename it,
              write the doc's tmp and rename it. Target = "doc:new" draws a new
              doc; "doc:old" replaces the doc the pruner listed (--replace).
    Viewer    appendFeedback: mkdir -p the directory, append one item.
    Consumer  takeFeedback: read the log, mkdir -p claims/, write
              claim.<pid>.<ms>.tmp in the directory, link it to claims/0.

  Design = "throw"  today's writers: a syscall that finds its directory or its
                    tmp gone throws ENOENT out of `pairtty show`, the viewer's
                    send, or a take.
  Design = "retry"  a writer that gets ENOENT starts its call over: saveDoc
                    from its mkdir, appendFeedback from its mkdir, a take from
                    its read.

  `fs` is the set of paths that exist. Each path names its parent in Parent.
  `fresh` holds the paths written after the session went idle; the session
  starts with every file old, including a tmp a crashed writer left behind.
*)
EXTENDS Naturals, FiniteSets

CONSTANTS Writers, Target, Design

VARIABLES
  fs,         \* paths that exist
  fresh,      \* paths written after the plan
  logItems,   \* items in feedback.jsonl: "old" from before, "new" from the viewer
  pc,         \* per actor
  got,        \* the items the consumer read
  delivered,  \* items a take handed to its agent
  sentNew,    \* the viewer's append returned
  drawn,      \* saveDoc returned
  failed      \* a writer's call threw

vars == <<fs, fresh, logItems, pc, got, delivered, sentNew, drawn, failed>>

Agent == "agent"
Viewer == "viewer"
Consumer == "consumer"
Pruner == "pruner"

Parent ==
  [p \in {"docs", "meta", "log", "claims", "metatmp", "claimtmp", "doc:old", "doc:new", "doctmp", "staletmp", "claim0"} |->
     CASE p \in {"doc:old", "doc:new", "doctmp", "staletmp"} -> "docs"
       [] p = "claim0" -> "claims"
       [] OTHER -> "dir"]
Paths == {"dir"} \cup DOMAIN Parent
Tmps == {"metatmp", "doctmp", "claimtmp", "staletmp"}

\* rmdirSync succeeds only on an empty directory.
Empty(d) == \A p \in DOMAIN Parent : Parent[p] = d => p \notin fs

TypeOK ==
  /\ fs \subseteq Paths
  /\ fresh \subseteq Paths
  /\ logItems \subseteq {"old", "new"}
  /\ delivered \subseteq {"old", "new"}
  /\ sentNew \in BOOLEAN /\ drawn \in BOOLEAN /\ failed \in BOOLEAN

Init ==
  /\ fs = {"dir", "docs", "meta", "log", "doc:old", "staletmp"}
  /\ fresh = {}
  /\ logItems = {"old"}
  /\ pc = [a \in {Agent, Viewer, Consumer, Pruner} |->
             CASE a \in {Agent, Viewer, Consumer} \ Writers -> "done"
               [] a = Consumer -> "read" [] a = Pruner -> "relist" [] OTHER -> "mkdir"]
  /\ got = {}
  /\ delivered = {}
  /\ sentNew = FALSE /\ drawn = FALSE /\ failed = FALSE

\* A syscall found its path gone. "throw" ends the call with an error; "retry" goes back to `start`.
Enoent(a, start) ==
  /\ IF Design = "throw"
       THEN failed' = TRUE /\ pc' = [pc EXCEPT ![a] = "done"]
       ELSE pc' = [pc EXCEPT ![a] = start] /\ UNCHANGED failed

Write(p) == fs' = fs \cup {p} /\ fresh' = fresh \cup {p}

---------------------------------------------------------------------------
\* saveDoc

AMkdir ==
  /\ pc[Agent] = "mkdir"
  /\ fs' = fs \cup {"dir", "docs"} /\ fresh' = fresh \cup ({"dir", "docs"} \ fs)
  /\ pc' = [pc EXCEPT ![Agent] = "wmeta"]
  /\ UNCHANGED <<logItems, got, delivered, sentNew, drawn, failed>>

\* writeFileSync(meta.json.<pid>.<ms>.tmp)
AWriteMeta ==
  /\ pc[Agent] = "wmeta"
  /\ IF "dir" \in fs
       THEN Write("metatmp") /\ pc' = [pc EXCEPT ![Agent] = "rmeta"] /\ UNCHANGED failed
       ELSE Enoent(Agent, "mkdir") /\ UNCHANGED <<fs, fresh>>
  /\ UNCHANGED <<logItems, got, delivered, sentNew, drawn>>

\* renameSync(tmp, meta.json)
ARenameMeta ==
  /\ pc[Agent] = "rmeta"
  /\ IF "metatmp" \in fs
       THEN /\ fs' = (fs \ {"metatmp"}) \cup {"meta"} /\ fresh' = fresh \cup {"meta"}
            /\ pc' = [pc EXCEPT ![Agent] = "wdoc"] /\ UNCHANGED failed
       ELSE Enoent(Agent, "mkdir") /\ UNCHANGED <<fs, fresh>>
  /\ UNCHANGED <<logItems, got, delivered, sentNew, drawn>>

\* writeFileSync(docs/<id>.json.<pid>.<ms>.tmp)
AWriteDoc ==
  /\ pc[Agent] = "wdoc"
  /\ IF "docs" \in fs
       THEN Write("doctmp") /\ pc' = [pc EXCEPT ![Agent] = "rdoc"] /\ UNCHANGED failed
       ELSE Enoent(Agent, "mkdir") /\ UNCHANGED <<fs, fresh>>
  /\ UNCHANGED <<logItems, got, delivered, sentNew, drawn>>

\* renameSync(tmp, docs/<id>.json)
ARenameDoc ==
  /\ pc[Agent] = "rdoc"
  /\ IF "doctmp" \in fs
       THEN /\ fs' = (fs \ {"doctmp"}) \cup {Target} /\ fresh' = fresh \cup {Target}
            /\ pc' = [pc EXCEPT ![Agent] = "done"] /\ drawn' = TRUE /\ UNCHANGED failed
       ELSE Enoent(Agent, "mkdir") /\ UNCHANGED <<fs, fresh, drawn>>
  /\ UNCHANGED <<logItems, got, delivered, sentNew>>

---------------------------------------------------------------------------
\* appendFeedback

VMkdir ==
  /\ pc[Viewer] = "mkdir"
  /\ fs' = fs \cup {"dir"} /\ fresh' = fresh \cup ({"dir"} \ fs)
  /\ pc' = [pc EXCEPT ![Viewer] = "append"]
  /\ UNCHANGED <<logItems, got, delivered, sentNew, drawn, failed>>

\* appendFileSync creates feedback.jsonl but not its directory.
VAppend ==
  /\ pc[Viewer] = "append"
  /\ IF "dir" \in fs
       THEN /\ Write("log") /\ logItems' = (IF "log" \in fs THEN logItems ELSE {}) \cup {"new"}
            /\ pc' = [pc EXCEPT ![Viewer] = "done"] /\ sentNew' = TRUE /\ UNCHANGED failed
       ELSE Enoent(Viewer, "mkdir") /\ UNCHANGED <<fs, fresh, logItems, sentNew>>
  /\ UNCHANGED <<got, delivered, drawn>>

---------------------------------------------------------------------------
\* takeFeedback. No claim exists at the start, so the consumer claims from offset 0.

\* taken(ch) and readNewFeedback. A log that is gone reads as no feedback.
CRead ==
  /\ pc[Consumer] = "read"
  /\ IF "log" \in fs /\ logItems # {} /\ "claim0" \notin fs
       THEN got' = logItems /\ pc' = [pc EXCEPT ![Consumer] = "mkdir"]
       ELSE got' = {} /\ pc' = [pc EXCEPT ![Consumer] = "done"]
  /\ UNCHANGED <<fs, fresh, logItems, delivered, sentNew, drawn, failed>>

CMkdir ==
  /\ pc[Consumer] = "mkdir"
  /\ fs' = fs \cup {"dir", "claims"} /\ fresh' = fresh \cup ({"dir", "claims"} \ fs)
  /\ pc' = [pc EXCEPT ![Consumer] = "wtmp"]
  /\ UNCHANGED <<logItems, got, delivered, sentNew, drawn, failed>>

\* writeFileSync(claim.<pid>.<ms>.tmp)
CWriteTmp ==
  /\ pc[Consumer] = "wtmp"
  /\ IF "dir" \in fs
       THEN Write("claimtmp") /\ pc' = [pc EXCEPT ![Consumer] = "link"] /\ UNCHANGED failed
       ELSE Enoent(Consumer, "read") /\ UNCHANGED <<fs, fresh>>
  /\ UNCHANGED <<logItems, got, delivered, sentNew, drawn>>

\* linkSync(tmp, claims/0), then rmSync(tmp) in `finally`.
CLink ==
  /\ pc[Consumer] = "link"
  /\ IF {"claimtmp", "claims"} \subseteq fs
       THEN /\ fs' = (fs \ {"claimtmp"}) \cup {"claim0"} /\ fresh' = fresh \cup {"claim0"}
            /\ delivered' = delivered \cup got
            /\ pc' = [pc EXCEPT ![Consumer] = "done"] /\ UNCHANGED failed
       ELSE /\ Enoent(Consumer, "read")
            /\ fs' = fs \ {"claimtmp"} /\ UNCHANGED <<fresh, delivered>>
  /\ UNCHANGED <<logItems, got, sentNew, drawn>>

---------------------------------------------------------------------------
\* removeOwnFiles

\* listing(ch) again: gone, not pairtty's, or active since the plan means keep it.
PRelist ==
  /\ pc[Pruner] = "relist"
  /\ pc' = [pc EXCEPT ![Pruner] =
              IF {"dir", "meta"} \subseteq fs /\ fs \cap fresh \cap {"meta", "log", "doc:old", "doc:new"} = {}
                THEN "rmdoc" ELSE "kept"]
  /\ UNCHANGED <<fs, fresh, logItems, got, delivered, sentNew, drawn, failed>>

Remove(from, paths, to) ==
  /\ pc[Pruner] = from
  /\ fs' = fs \ paths
  /\ pc' = [pc EXCEPT ![Pruner] = to]
  /\ UNCHANGED <<fresh, got, delivered, sentNew, drawn, failed>>

PRmDoc == Remove("rmdoc", {"doc:old"}, "rmlog") /\ UNCHANGED logItems
PRmLog == Remove("rmlog", {"log"}, "rmmeta") /\ logItems' = {}
PRmMeta == Remove("rmmeta", {"meta"}, "rmclaims") /\ UNCHANGED logItems
PRmClaims == Remove("rmclaims", {"claims", "claim0"}, "tmpdocs") /\ UNCHANGED logItems

\* readdirSync(d) and rmSync of every *.<pid>.<ms>.tmp in it, then rmdirSync(d).
\* A missing or non-empty d throws, and the catch moves on.
PTmps(d, from, to) ==
  Remove(from, {p \in Tmps : Parent[p] = d /\ d \in fs}, to) /\ UNCHANGED logItems
PRmdir(d, from, to) ==
  Remove(from, IF d \in fs /\ Empty(d) THEN {d} ELSE {}, to) /\ UNCHANGED logItems

Next ==
  \/ AMkdir \/ AWriteMeta \/ ARenameMeta \/ AWriteDoc \/ ARenameDoc
  \/ VMkdir \/ VAppend
  \/ CRead \/ CMkdir \/ CWriteTmp \/ CLink
  \/ PRelist \/ PRmDoc \/ PRmLog \/ PRmMeta \/ PRmClaims
  \/ PTmps("docs", "tmpdocs", "rmdirdocs") \/ PRmdir("docs", "rmdirdocs", "tmpdir")
  \/ PTmps("dir", "tmpdir", "rmdirdir") \/ PRmdir("dir", "rmdirdir", "done")

Spec == Init /\ [][Next]_vars

\* No `pairtty show`, send from the viewer, or take fails because a prune ran beside it.
NoFailure == ~failed

\* Feedback the user sent after the session went idle reached the agent or is still waiting for it.
NoLoss ==
  sentNew =>
    \/ "new" \in logItems /\ "log" \in fs
    \/ "new" \in delivered
    \/ pc[Consumer] \in {"mkdir", "wtmp", "link"} /\ "new" \in got

\* The doc the agent just drew is there.
DrawnDocKept == drawn => Target \in fs
=============================================================================
