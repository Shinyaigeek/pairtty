------------------------------- MODULE DocStore -------------------------------
(*
  Docs in one session's docs/ against a clear and a reader
  (packages/store/src/feedback/feedback.repository.ts, packages/cli/src/show/show.usecase.ts).

  Two agents' calls run at once. "rep" replaces doc d1, which a show drew
  earlier: docToReplace loads it, then saveDoc rewrites it under the same id.
  "new" shows doc d2 for the first time. A clear (`pairtty clear`, MCP
  clear_ui) removes docs/ with rmSync(recursive), which in this model removes
  every file in one step. The viewer loads docs (refresh, loadDoc).

  Design = "inplace"  saveDoc writes the doc's file in place.
  Design = "rename"   today's saveDoc: mkdir docs/, write a temporary file in
                      docs/, rename it over the doc. A missing docs/ or
                      temporary file throws ENOENT out of show.
  Design = "retry"    rename, but ENOENT makes saveDoc mkdir docs/ and write
                      the temporary file again.

  A doc file is "none", "partial" (a write has begun and not finished), "old"
  or "new".
*)
EXTENDS FiniteSets

CONSTANTS Design

Ids == {"d1", "d2"}
Writers == {"rep", "new"}
IdOf == [w \in Writers |-> IF w = "rep" THEN "d1" ELSE "d2"]

VARIABLES
  dir,      \* docs/ exists
  file,     \* file[id]: the content of docs/<id>.json
  tmp,      \* the ids with a temporary file in docs/
  pc,       \* per writer
  cleared,  \* ids whose doc file a clear removed
  torn      \* a reader loaded a doc that was partly written

vars == <<dir, file, tmp, pc, cleared, torn>>

Present(id) == file[id] # "none"

TypeOK ==
  /\ dir \in BOOLEAN
  /\ file \in [Ids -> {"none", "partial", "old", "new"}]
  /\ tmp \subseteq Ids
  /\ cleared \subseteq Ids
  /\ torn \in BOOLEAN

Init ==
  /\ dir = TRUE
  /\ file = [id \in Ids |-> IF id = "d1" THEN "old" ELSE "none"]
  /\ tmp = {}
  /\ pc = [w \in Writers |-> IF w = "rep" THEN "check" ELSE "mkdir"]
  /\ cleared = {}
  /\ torn = FALSE

\* docToReplace: loadDoc finds the doc, or the replace is refused.
Check ==
  /\ pc["rep"] = "check"
  /\ pc' = [pc EXCEPT !["rep"] = IF file["d1"] \in {"old", "new"} THEN "mkdir" ELSE "refused"]
  /\ UNCHANGED <<dir, file, tmp, cleared, torn>>

\* mkdirSync(ch.docs, { recursive: true }). saveDoc's meta.json write is left out.
Mkdir(w) ==
  /\ pc[w] = "mkdir"
  /\ dir' = TRUE
  /\ pc' = [pc EXCEPT ![w] = "write"]
  /\ UNCHANGED <<file, tmp, cleared, torn>>

\* ENOENT from a write or a rename.
Enoent(w) ==
  /\ pc' = [pc EXCEPT ![w] = IF Design = "retry" THEN "mkdir" ELSE "failed"]
  /\ UNCHANGED <<dir, file, tmp, cleared, torn>>

\* "inplace": writeFileSync(docs/<id>.json) has begun. "rename", "retry":
\* writeFileSync(tmp), whole, under a name listDocs and loadDoc never read.
Write(w) ==
  /\ pc[w] = "write"
  /\ IF ~dir
       THEN Enoent(w)
       ELSE /\ IF Design = "inplace"
                 THEN /\ file' = [file EXCEPT ![IdOf[w]] = "partial"] /\ UNCHANGED tmp
                 ELSE /\ tmp' = tmp \cup {IdOf[w]} /\ UNCHANGED file
            /\ pc' = [pc EXCEPT ![w] = "finish"]
            /\ UNCHANGED <<dir, cleared, torn>>

\* "inplace": the write ends; a file a clear unlinked meanwhile stays gone.
\* "rename", "retry": renameSync(tmp, docs/<id>.json).
Finish(w) ==
  /\ pc[w] = "finish"
  /\ IF Design = "inplace"
       THEN /\ file' = [file EXCEPT ![IdOf[w]] = IF @ = "partial" THEN "new" ELSE @]
            /\ pc' = [pc EXCEPT ![w] = "done"]
            /\ UNCHANGED <<dir, tmp, cleared, torn>>
       ELSE IF IdOf[w] \notin tmp
         THEN Enoent(w)
         ELSE /\ file' = [file EXCEPT ![IdOf[w]] = "new"]
              /\ tmp' = tmp \ {IdOf[w]}
              /\ pc' = [pc EXCEPT ![w] = "done"]
              /\ UNCHANGED <<dir, cleared, torn>>

\* clearSession: rmSync(ch.docs, { recursive: true, force: true }).
Clear ==
  /\ cleared' = cleared \cup {id \in Ids : Present(id)}
  /\ file' = [id \in Ids |-> "none"]
  /\ tmp' = {}
  /\ dir' = FALSE
  /\ UNCHANGED <<pc, torn>>

\* loadDoc(ch, id) in the viewer's refresh.
Read(id) ==
  /\ Present(id)
  /\ torn' = (torn \/ file[id] = "partial")
  /\ UNCHANGED <<dir, file, tmp, pc, cleared>>

Next ==
  \/ Check \/ Clear
  \/ \E w \in Writers : Mkdir(w) \/ Write(w) \/ Finish(w)
  \/ \E id \in Ids : Read(id)

Spec == Init /\ [][Next]_vars

\* A reader sees a doc's old version or its new one, never part of a write.
NoTornRead == ~torn

\* show and a replace do not throw because a clear ran beside them.
NoFailure == \A w \in Writers : pc[w] # "failed"

\* A doc a clear removed does not come back. Ids are never reused, so only a
\* replace that loaded the doc before the clear could bring it back.
ClearIsFinal == \A id \in cleared : ~Present(id)
=============================================================================
