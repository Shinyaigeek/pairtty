// The docs of one session as an agent and the viewer see them, one action per
// call: showSource for a new doc, docToReplace then showSource for a replace,
// clearSession, and the viewer's listDocs. Docs are numbered in the order shows
// drew them, and each holds the title it was last drawn with.
// packages/cli/test/docs.conformance.test.ts replays traces of this spec
// against the real store and show, and compares after every step.
module docSession {
  pure val MAX_DOCS = 3
  pure val TITLES = Set("a", "b")

  type Doc = { title: str, created: int }

  // The docs in docs/, by number.
  var docs: int -> Doc
  // The number the next show gets.
  var shown: int
  // The docs shown since the last clear.
  var sinceClear: Set[int]
  // The call that made this state, the number a replace asked for, and whether it was refused.
  var call: str
  var asked: int
  var refused: bool
  // What the last listDocs returned.
  var listed: List[int]

  // docs/ as listDocs returns it: oldest first, so the newest is last.
  val ids = range(0, MAX_DOCS).foldl([], (l, i) => if (docs.keys().contains(i)) l.append(i) else l)

  action init = all {
    docs' = Map(),
    shown' = 0,
    sinceClear' = Set(),
    call' = "init",
    asked' = -1,
    refused' = false,
    listed' = [],
  }

  action show = nondet title = TITLES.oneOf() all {
    shown < MAX_DOCS,
    docs' = docs.put(shown, { title: title, created: shown }),
    shown' = shown + 1,
    sinceClear' = sinceClear.union(Set(shown)),
    call' = "show",
    asked' = -1,
    refused' = false,
    listed' = listed,
  }

  // An id never shown, or one a clear removed, is refused and nothing changes.
  action replace = nondet id = 0.to(MAX_DOCS - 1).oneOf() nondet title = TITLES.oneOf() all {
    if (docs.keys().contains(id)) all {
      docs' = docs.set(id, { ...docs.get(id), title: title }),
      refused' = false,
    } else all {
      docs' = docs,
      refused' = true,
    },
    shown' = shown,
    sinceClear' = sinceClear,
    call' = "replace",
    asked' = id,
    listed' = listed,
  }

  action clear = all {
    docs' = Map(),
    shown' = shown,
    sinceClear' = Set(),
    call' = "clear",
    asked' = -1,
    refused' = false,
    listed' = listed,
  }

  action list = all {
    listed' = ids,
    docs' = docs,
    shown' = shown,
    sinceClear' = sinceClear,
    call' = "list",
    asked' = -1,
    refused' = false,
  }

  action step = any { show, replace, clear, list }

  // listDocs returns the docs in the order they were shown, so the newest new doc is last.
  val NewestLast = listed.indices().forall(i => i == 0 or listed[i - 1] < listed[i])

  // A replace keeps a doc's number and when it was created.
  val ReplaceKeepsIdentity = docs.keys().forall(id => docs.get(id).created == id)

  // Only a show adds a doc: every doc in docs/ was shown since the last clear.
  val ReplaceNeverAdds = docs.keys().subseteq(sinceClear)

  // A replace is refused exactly when its doc is not in docs/. Together with ReplaceNeverAdds,
  // a refused replace changes nothing and an accepted one rewrites a doc that was there.
  val RefusesMissing = call == "replace" implies (refused iff not(docs.keys().contains(asked)))

  // A clear leaves no doc.
  val ClearRemovesAll = call == "clear" implies docs.keys() == Set()

  run replaceKeepsIdAndCreatedTest =
    init.then(show).then(show).then(replace).then(list)
      .expect(listed == [0, 1] and ReplaceKeepsIdentity)

  run replaceAfterClearIsRefusedTest =
    init.then(show).then(clear).then(replace)
      .expect(refused and ids == [])

  run newestIsLastTest =
    init.then(show).then(show).then(show).then(list)
      .expect(listed == [0, 1, 2])
}
