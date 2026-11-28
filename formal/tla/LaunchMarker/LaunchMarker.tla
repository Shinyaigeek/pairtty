---------------------------- MODULE LaunchMarker ----------------------------
(*
  `pairtty show` opening a viewer pane for a session no viewer shows
  (openViewer in packages/cli/src/panes/panes.repository.ts). A marker in the session records
  that a pane was opened a moment ago, so a show within LAUNCH_GRACE_MS of it
  reports the viewer as starting instead of opening another. Two shows run at
  once: an agent's parallel tool calls, or the CLI beside the MCP server.

  Design = "write"  the code before record 0006: read viewer-launch; if it is
                    younger than the grace, report "starting"; otherwise write
                    it, split a pane, and remove it if the split failed.
  Design = "age"    create the marker with O_EXCL; on EEXIST, report
                    "starting" if it is young, or remove it if it is old and
                    try again. This is the lock broken by its age of record 0001.
  Design = "claim"  launches/<n>, one file per launch. Read the largest n; if
                    it is young, report "starting"; otherwise create
                    launches/<n+1> with link(2), which fails when another show
                    got there first, and read again on EEXIST. A failed split
                    rewrites its claim's time as 0 instead of removing it.
  Design = "claimrm" the same, but a failed split removes its claim.

  `marks[i]` is the marker file i: "none", "young" or "old". The designs with
  one marker use marks[1]. `Tick` is the grace passing.
*)
EXTENDS Naturals

CONSTANTS Launchers, MaxN, Design

VARIABLES
  marks,   \* marker files
  pc,      \* per launcher
  seen,    \* "claim": the largest n the launcher read
  mine,    \* "claim": the n the launcher created
  opened   \* panes opened since the last Tick

vars == <<marks, pc, seen, mine, opened>>

Slots == 1..MaxN
Highest == IF \A i \in Slots : marks[i] = "none" THEN 0
           ELSE CHOOSE i \in Slots : marks[i] /= "none" /\ \A j \in Slots : j > i => marks[j] = "none"

TypeOK ==
  /\ marks \in [Slots -> {"none", "young", "old"}]
  /\ pc \in [Launchers -> {"idle", "write", "stat", "break", "link", "split", "rm", "done"}]
  /\ opened \in Nat

Init ==
  /\ marks = [i \in Slots |-> "none"]
  /\ pc = [l \in Launchers |-> "idle"]
  /\ seen = [l \in Launchers |-> 0]
  /\ mine = [l \in Launchers |-> 1]
  /\ opened = 0

Go(l, p) == pc' = [pc EXCEPT ![l] = p]

\* "write": readFileSync(marker) and the age test.
Read(l) ==
  /\ Design = "write" /\ pc[l] = "idle"
  /\ Go(l, IF marks[1] = "young" THEN "done" ELSE "write")
  /\ UNCHANGED <<marks, seen, mine, opened>>

\* "write": writeFileSync(marker, now).
Write(l) ==
  /\ pc[l] = "write"
  /\ marks' = [marks EXCEPT ![1] = "young"] /\ Go(l, "split")
  /\ UNCHANGED <<seen, mine, opened>>

\* "age": writeFileSync(marker, now, { flag: "wx" }).
Create(l) ==
  /\ Design = "age" /\ pc[l] = "idle"
  /\ IF marks[1] = "none"
       THEN marks' = [marks EXCEPT ![1] = "young"] /\ Go(l, "split")
       ELSE UNCHANGED marks /\ Go(l, "stat")
  /\ UNCHANGED <<seen, mine, opened>>

\* "age": on EEXIST, read the marker's age.
Stat(l) ==
  /\ pc[l] = "stat"
  /\ Go(l, CASE marks[1] = "young" -> "done" [] marks[1] = "old" -> "break" [] OTHER -> "idle")
  /\ UNCHANGED <<marks, seen, mine, opened>>

\* "age": rmSync(marker) of a marker seen old, then try again.
Break(l) ==
  /\ pc[l] = "break"
  /\ marks' = [marks EXCEPT ![1] = "none"] /\ Go(l, "idle")
  /\ UNCHANGED <<seen, mine, opened>>

\* "claim": readdirSync(launches) and the age of the largest.
ReadLast(l) ==
  /\ Design \in {"claim", "claimrm"} /\ pc[l] = "idle"
  /\ IF Highest > 0 /\ marks[Highest] = "young"
       THEN Go(l, "done") /\ UNCHANGED seen
       ELSE seen' = [seen EXCEPT ![l] = Highest] /\ Go(l, "link")
  /\ UNCHANGED <<marks, mine, opened>>

\* "claim": linkSync(tmp, launches/<n+1>). EEXIST reads again.
Link(l) ==
  /\ pc[l] = "link" /\ seen[l] < MaxN
  /\ IF marks[seen[l] + 1] = "none"
       THEN /\ marks' = [marks EXCEPT ![seen[l] + 1] = "young"]
            /\ mine' = [mine EXCEPT ![l] = seen[l] + 1]
            /\ Go(l, "split")
       ELSE UNCHANGED <<marks, mine>> /\ Go(l, "idle")
  /\ UNCHANGED <<seen, opened>>

\* The multiplexer's split, which opens a pane or fails.
Split(l) ==
  /\ pc[l] = "split"
  /\ \/ opened' = opened + 1 /\ Go(l, "done")
     \/ UNCHANGED opened /\ Go(l, "rm")
  /\ UNCHANGED <<marks, seen, mine>>

\* A failed split takes back the launcher's marker: "write" and "age" remove it,
\* "claim" rewrites its time as 0, so the next show finds it old. Removing a
\* claim would let a show reuse its number.
Rm(l) ==
  /\ pc[l] = "rm"
  /\ marks' = CASE Design = "claim" -> [marks EXCEPT ![mine[l]] = "old"]
              [] Design = "claimrm" -> [marks EXCEPT ![mine[l]] = "none"]
              [] OTHER -> [marks EXCEPT ![1] = "none"]
  /\ Go(l, "done")
  /\ UNCHANGED <<seen, mine, opened>>

\* Another `pairtty show` from the same launcher.
Again(l) ==
  /\ pc[l] = "done" /\ Go(l, "idle")
  /\ UNCHANGED <<marks, seen, mine, opened>>

\* The grace passes. A launcher splits within the grace of its marker, so no
\* launcher is between its marker and its split.
Tick ==
  /\ \A l \in Launchers : pc[l] /= "split"
  /\ marks' = [i \in Slots |-> IF marks[i] = "young" THEN "old" ELSE marks[i]]
  /\ opened' = 0
  /\ UNCHANGED <<pc, seen, mine>>

Next ==
  \/ Tick
  \/ \E l \in Launchers :
       Read(l) \/ Write(l) \/ Create(l) \/ Stat(l) \/ Break(l) \/ ReadLast(l) \/ Link(l) \/ Split(l) \/ Rm(l) \/ Again(l)

Spec == Init /\ [][Next]_vars

\* One session gets at most one viewer pane per grace window.
AtMostOneLaunch == opened <= 1
=============================================================================
