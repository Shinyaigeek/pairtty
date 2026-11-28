---------------------------- MODULE ViewerRegistry ----------------------------
(*
  The registry of running viewers under ~/.pairtty/viewers/
  (packages/store/src/feedback/feedback.repository.ts: claimViewer, releaseViewer, liveViewers).

  A viewer writes its file with atomicWrite when it starts and on every session
  switch, and removes it when it quits. A killed viewer leaves its file. A
  reader (`pairtty show`, `pairtty prune`, listSessions) reads every file,
  lists the ones whose pid is alive, and removes the others.

  Design = "pid"       the code before record 0005: the file is viewers/<pid>.json.
  Design = "instance"  viewers/<pid>-<token>.json, with a token the viewer picks
                       once at start, so two processes never write one name.

  Reuse = TRUE lets a new process take the pid of a dead one: a later viewer,
  or another program (`Other`). Reuse = FALSE gives every process a pid never
  used before.
*)
EXTENDS Naturals, FiniteSets

CONSTANTS Viewers, Readers, Pids, Sessions, Design, Reuse

VARIABLES
  state,   \* per viewer: "off" (not started), "on", "done" (quit or killed)
  pid,     \* the viewer's pid, once started
  shows,   \* the session the viewer shows
  others,  \* pids held by processes that are not viewers
  used,    \* every pid any process has held
  files,   \* file name -> its entry, or None
  rpc,     \* per reader
  todo,    \* names the reader's readdirSync returned and it has not read yet
  cur,     \* the name the reader is on
  got      \* the entry the reader read from it

vars == <<state, pid, shows, others, used, files, rpc, todo, cur, got>>

None == [pid |-> 0, session |-> "none"]
Entries == [pid : Pids, session : Sessions]
Names == IF Design = "pid" THEN Pids ELSE Pids \X Viewers
Name(v) == IF Design = "pid" THEN pid[v] ELSE <<pid[v], v>>

Alive(p) == p \in others \/ \E v \in Viewers : state[v] = "on" /\ pid[v] = p
Free == {p \in Pids : IF Reuse THEN ~Alive(p) ELSE p \notin used}

TypeOK ==
  /\ state \in [Viewers -> {"off", "on", "done"}]
  /\ pid \in [Viewers -> Pids \cup {0}]
  /\ shows \in [Viewers -> Sessions]
  /\ others \subseteq Pids
  /\ files \in [Names -> Entries \cup {None}]
  /\ rpc \in [Readers -> {"idle", "next", "read", "check", "rm"}]

Init ==
  /\ state = [v \in Viewers |-> "off"]
  /\ pid = [v \in Viewers |-> 0]
  /\ shows = [v \in Viewers |-> CHOOSE s \in Sessions : TRUE]
  /\ others = {}
  /\ used = {}
  /\ files = [n \in Names |-> None]
  /\ rpc = [r \in Readers |-> "idle"]
  /\ todo = [r \in Readers |-> {}]
  /\ cur = [r \in Readers |-> CHOOSE n \in Names : TRUE]
  /\ got = [r \in Readers |-> None]

ReaderVars == <<rpc, todo, cur, got>>

\* The process starts and claimViewer writes its file.
Start(v, p, s) ==
  /\ state[v] = "off" /\ p \in Free
  /\ state' = [state EXCEPT ![v] = "on"]
  /\ pid' = [pid EXCEPT ![v] = p]
  /\ shows' = [shows EXCEPT ![v] = s]
  /\ used' = used \cup {p}
  /\ files' = [files EXCEPT ![IF Design = "pid" THEN p ELSE <<p, v>>] = [pid |-> p, session |-> s]]
  /\ UNCHANGED <<others>> /\ UNCHANGED ReaderVars

\* claimViewer on a switch: atomicWrite renames over the viewer's own file.
Switch(v, s) ==
  /\ state[v] = "on"
  /\ shows' = [shows EXCEPT ![v] = s]
  /\ files' = [files EXCEPT ![Name(v)] = [pid |-> pid[v], session |-> s]]
  /\ UNCHANGED <<state, pid, others, used>> /\ UNCHANGED ReaderVars

\* releaseViewer, then exit.
Quit(v) ==
  /\ state[v] = "on"
  /\ state' = [state EXCEPT ![v] = "done"]
  /\ files' = [files EXCEPT ![Name(v)] = None]
  /\ UNCHANGED <<pid, shows, others, used>> /\ UNCHANGED ReaderVars

\* Killed, or its terminal closed: the file stays.
Kill(v) ==
  /\ state[v] = "on"
  /\ state' = [state EXCEPT ![v] = "done"]
  /\ UNCHANGED <<pid, shows, others, used, files>> /\ UNCHANGED ReaderVars

\* Another program starts and takes a free pid.
Other(p) ==
  /\ p \in Free
  /\ others' = others \cup {p}
  /\ used' = used \cup {p}
  /\ UNCHANGED <<state, pid, shows, files>> /\ UNCHANGED ReaderVars

\* liveViewers: readdirSync(viewersDir()).
List(r) ==
  /\ rpc[r] = "idle"
  /\ todo' = [todo EXCEPT ![r] = {n \in Names : files[n] /= None}]
  /\ rpc' = [rpc EXCEPT ![r] = "next"]
  /\ UNCHANGED <<state, pid, shows, others, used, files, cur, got>>

Pick(r) ==
  /\ rpc[r] = "next"
  /\ IF todo[r] = {}
       THEN /\ rpc' = [rpc EXCEPT ![r] = "idle"] /\ UNCHANGED <<todo, cur>>
       ELSE \E n \in todo[r] :
              /\ cur' = [cur EXCEPT ![r] = n]
              /\ todo' = [todo EXCEPT ![r] = todo[r] \ {n}]
              /\ rpc' = [rpc EXCEPT ![r] = "read"]
  /\ UNCHANGED <<state, pid, shows, others, used, files, got>>

\* readFileSync: a file removed since the readdir is skipped.
Read(r) ==
  /\ rpc[r] = "read"
  /\ IF files[cur[r]] = None
       THEN rpc' = [rpc EXCEPT ![r] = "next"] /\ UNCHANGED got
       ELSE /\ got' = [got EXCEPT ![r] = files[cur[r]]]
            /\ rpc' = [rpc EXCEPT ![r] = "check"]
  /\ UNCHANGED <<state, pid, shows, others, used, files, todo, cur>>

\* pidAlive: kill(pid, 0). A live pid is listed; a dead one goes to rmSync.
Check(r) ==
  /\ rpc[r] = "check"
  /\ rpc' = [rpc EXCEPT ![r] = IF Alive(got[r].pid) THEN "next" ELSE "rm"]
  /\ UNCHANGED <<state, pid, shows, others, used, files, todo, cur, got>>

\* rmSync(path, { force: true }): removes whatever is at the path now.
Rm(r) ==
  /\ rpc[r] = "rm"
  /\ files' = [files EXCEPT ![cur[r]] = None]
  /\ rpc' = [rpc EXCEPT ![r] = "next"]
  /\ UNCHANGED <<state, pid, shows, others, used, todo, cur, got>>

Next ==
  \/ \E v \in Viewers, p \in Pids, s \in Sessions : Start(v, p, s)
  \/ \E v \in Viewers, s \in Sessions : Switch(v, s)
  \/ \E v \in Viewers : Quit(v) \/ Kill(v)
  \/ \E p \in Pids : Reuse /\ Other(p)
  \/ \E r \in Readers : List(r) \/ Pick(r) \/ Read(r) \/ Check(r) \/ Rm(r)

Spec == Init /\ [][Next]_vars

\* Every running viewer has its file, naming the session it shows, so the next
\* reader lists it: `pairtty show` says "here" and opens no second pane, and
\* prune leaves the session alone.
NoHiddenViewer ==
  \A v \in Viewers : state[v] = "on" => files[Name(v)] = [pid |-> pid[v], session |-> shows[v]]

\* Every file a reader would list belongs to a running viewer showing that
\* session. Pid reuse breaks it: the pid of a killed viewer now names another
\* process.
NoGhostViewer ==
  \A n \in Names :
    (files[n] /= None /\ Alive(files[n].pid)) =>
      \E v \in Viewers : state[v] = "on" /\ pid[v] = files[n].pid /\ shows[v] = files[n].session
=============================================================================
