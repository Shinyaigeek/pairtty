---------------------------- MODULE DailyPrune ----------------------------
(*
  The daily prune `pairtty show` starts (claimDailyPrune in
  packages/store/src/prune/prune.repository.ts, prune in prune.usecase.ts, pruneDaily in packages/cli/src/show/show.usecase.ts).

  A show stats ~/.pairtty/last-prune. If it is younger than a day, the show
  skips; otherwise it writes the marker and spawns `pairtty prune`. A prune
  lists the idle sessions, then for each one lists it again and, if it is
  still pairtty's, removes its files in order: the docs, meta.json, claims/,
  and the directory. Every removal uses `force` or a `try`, so a file already
  gone is not an error.

  Every session in the model is idle, so a prune removes each one whole.
  `Tick` is a day passing.

  Force = TRUE is the code. Force = FALSE makes removing a part that is
  already gone throw, as rmSync without `force` would; the prune then leaves
  that session as it is.
*)
EXTENDS Naturals, FiniteSets

CONSTANTS Shows, Sessions, Force

Parts == <<"docs", "meta", "claims", "dir">>

VARIABLES
  marker,   \* last-prune: "none", "young" or "old"
  spc,      \* per show
  started,  \* prunes started since the last Tick
  ppc,      \* per prune (one per show): "off", "list", "next", "rm", "done"
  plan,     \* sessions the prune's listing found and it has not handled yet
  cur,      \* the session it is removing
  step,     \* the index in Parts of the next removal
  files,    \* per session, the parts still on disk
  failed    \* a removal threw

vars == <<marker, spc, started, ppc, plan, cur, step, files, failed>>

AllParts == {Parts[i] : i \in 1..4}

TypeOK ==
  /\ marker \in {"none", "young", "old"}
  /\ spc \in [Shows -> {"idle", "write", "done"}]
  /\ ppc \in [Shows -> {"off", "list", "next", "rm", "done"}]
  /\ files \in [Sessions -> SUBSET AllParts]
  /\ failed \in BOOLEAN

Init ==
  /\ marker = "old"
  /\ spc = [s \in Shows |-> "idle"]
  /\ started = 0
  /\ ppc = [s \in Shows |-> "off"]
  /\ plan = [s \in Shows |-> {}]
  /\ cur = [s \in Shows |-> CHOOSE x \in Sessions : TRUE]
  /\ step = [s \in Shows |-> 1]
  /\ files = [x \in Sessions |-> AllParts]
  /\ failed = FALSE

PruneVars == <<ppc, plan, cur, step, files, failed>>

\* claimDailyPrune: statSync(marker) and the age test.
Stat(s) ==
  /\ spc[s] = "idle"
  /\ spc' = [spc EXCEPT ![s] = IF marker = "young" THEN "done" ELSE "write"]
  /\ UNCHANGED <<marker, started>> /\ UNCHANGED PruneVars

\* writeFileSync(marker, ""), then Bun.spawn of `pairtty prune`.
Write(s) ==
  /\ spc[s] = "write"
  /\ marker' = "young"
  /\ spc' = [spc EXCEPT ![s] = "done"]
  /\ started' = started + 1
  /\ ppc' = [ppc EXCEPT ![s] = "list"]
  /\ UNCHANGED <<plan, cur, step, files, failed>>

Tick ==
  /\ marker' = IF marker = "young" THEN "old" ELSE marker
  /\ started' = 0
  /\ UNCHANGED spc /\ UNCHANGED PruneVars

\* listSessionsWithFiles and planPrune: the sessions pairtty wrote, by meta.json.
List(s) ==
  /\ ppc[s] = "list"
  /\ plan' = [plan EXCEPT ![s] = {x \in Sessions : "dir" \in files[x] /\ "meta" \in files[x]}]
  /\ ppc' = [ppc EXCEPT ![s] = "next"]
  /\ UNCHANGED <<marker, spc, started, cur, step, files, failed>>

\* removeOwnFiles: list the session again; a session that is no longer
\* pairtty's, because another prune removed its meta.json, is left.
Relist(s) ==
  /\ ppc[s] = "next"
  /\ IF plan[s] = {}
       THEN ppc' = [ppc EXCEPT ![s] = "done"] /\ UNCHANGED <<plan, cur, step>>
       ELSE \E x \in plan[s] :
              /\ plan' = [plan EXCEPT ![s] = plan[s] \ {x}]
              /\ cur' = [cur EXCEPT ![s] = x]
              /\ step' = [step EXCEPT ![s] = 1]
              /\ ppc' = [ppc EXCEPT ![s] = IF "meta" \in files[x] /\ "dir" \in files[x] THEN "rm" ELSE "next"]
  /\ UNCHANGED <<marker, spc, started, files, failed>>

\* One removal: rmSync with force for docs, meta.json and claims/, and
\* rmdirSync inside a try for the directory. A part already gone is no error.
Remove(s) ==
  /\ ppc[s] = "rm"
  /\ IF ~Force /\ Parts[step[s]] \notin files[cur[s]]
       THEN /\ failed' = TRUE
            /\ ppc' = [ppc EXCEPT ![s] = "next"]
            /\ UNCHANGED <<files, step>>
       ELSE /\ files' = [files EXCEPT ![cur[s]] = @ \ {Parts[step[s]]}]
            /\ UNCHANGED failed
            /\ IF step[s] = 4
                 THEN ppc' = [ppc EXCEPT ![s] = "next"] /\ UNCHANGED step
                 ELSE step' = [step EXCEPT ![s] = step[s] + 1] /\ UNCHANGED ppc
  /\ UNCHANGED <<marker, spc, started, plan, cur>>

Next ==
  \/ Tick
  \/ \E s \in Shows : Stat(s) \/ Write(s) \/ List(s) \/ Relist(s) \/ Remove(s)

Spec == Init /\ [][Next]_vars

\* At most one prune starts per day.
AtMostOnePrune == started <= 1

\* No prune fails because another ran beside it.
NoFailure == ~failed

\* Once every prune that started has finished, the end state is the one a
\* single prune leaves: every idle session is gone.
SameEnd ==
  ((\E s \in Shows : ppc[s] = "done") /\ \A s \in Shows : ppc[s] \in {"off", "done"})
    => \A x \in Sessions : files[x] = {}
=============================================================================
