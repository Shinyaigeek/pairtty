// What `planPrune` in packages/store/src/prune/prune.repository.ts decides to remove, for every
// listing of two sessions and every context the caller can pass. Each step is
// one call: the listings or the context change, and `plan` is what the call
// returns. packages/store/test/prune.conformance.test.ts replays traces of this
// spec against the real planPrune.
//
// Times are abstract. A doc, or the newer of feedback.jsonl and meta.json, has
// time 0 when it is older than the cutoff and time 1 when it is not. Every
// listed session has meta.json, so the newer of the two always has a time.
module prunePlan {
  pure val CUTOFF = 1
  pure val TIMES = Set(0, 1)
  pure val ABSENT = -1
  pure val NAMES = Set("here", "claude-1")
  pure val CALLERS = NAMES.union(Set("elsewhere"))
  pure val DOCS = Set("d0", "d1")
  // The listed sessions named claude-<pid>, and their pid.
  pure val PIDS = Map("claude-1" -> 1)

  type Listing = { docs: str -> int, feedbackOrMeta: int, unread: Set[str] }
  type Removal = { session: str, whole: bool, docs: Set[str] }

  var listings: str -> Listing
  // Sessions a live viewer shows.
  var viewed: Set[str]
  // Pids that still run.
  var alive: Set[int]
  // The session of the agent that runs the prune.
  var caller: str
  // What planPrune returned for the state above.
  var plan: Set[Removal]

  pure def lastActivity(s: Listing): int =
    s.docs.keys().fold(s.feedbackOrMeta, (m, d) => if (s.docs.get(d) > m) s.docs.get(d) else m)

  pure def claudeRuns(name: str, alive: Set[int]): bool =
    PIDS.keys().contains(name) and alive.contains(PIDS.get(name))

  pure def planFor(listings: str -> Listing, viewed: Set[str], alive: Set[int], caller: str): Set[Removal] =
    listings.keys().filter(n => not(viewed.contains(n))).fold(Set(), (acc, n) => {
      val s = listings.get(n)
      val keepWhole = claudeRuns(n, alive) or (n == caller and s.unread.size() > 0)
      val old = s.docs.keys().filter(d => s.docs.get(d) < CUTOFF and not(s.unread.contains(d)))
      if (not(keepWhole) and lastActivity(s) < CUTOFF) acc.union(Set({ session: n, whole: true, docs: s.docs.keys() }))
      else if (old.size() > 0) acc.union(Set({ session: n, whole: false, docs: old }))
      else acc
    })

  // A listing from a time per doc (ABSENT when the doc is not there) and whether feedback not yet taken refers to it.
  pure def listingOf(t0: int, t1: int, feedbackOrMeta: int, u0: bool, u1: bool): Listing = {
    val present = DOCS.filter(d => (if (d == "d0") t0 else t1) != ABSENT)
    {
      docs: present.mapBy(d => if (d == "d0") t0 else t1),
      feedbackOrMeta: feedbackOrMeta,
      unread: present.filter(d => if (d == "d0") u0 else u1),
    }
  }

  action given(ls: str -> Listing, v: Set[str], a: Set[int], c: str): bool = all {
    listings' = ls,
    viewed' = v,
    alive' = a,
    caller' = c,
    plan' = planFor(ls, v, a, c),
  }

  // No session listed yet. Steps add sessions one at a time.
  action init = all {
    listings' = Map(),
    viewed' = Set(),
    alive' = Set(),
    caller' = "elsewhere",
    plan' = Set(),
  }

  // One session appears or its files change: an agent draws or replaces a doc, the user sends feedback, a take consumes it, time passes.
  action relist = {
    nondet n = NAMES.oneOf()
    nondet t0 = Set(ABSENT).union(TIMES).oneOf()
    nondet t1 = Set(ABSENT).union(TIMES).oneOf()
    nondet f = TIMES.oneOf()
    nondet u0 = Bool.oneOf()
    nondet u1 = Bool.oneOf()
    given(listings.put(n, listingOf(t0, t1, f, u0, u1)), viewed, alive, caller)
  }

  // A viewer switches session or quits, an agent process exits, or another agent runs the prune.
  action recontext = {
    nondet v = NAMES.powerset().oneOf()
    nondet a = Set(1).powerset().oneOf()
    nondet c = CALLERS.oneOf()
    given(listings, v, a, c)
  }

  action step = any { relist, recontext }

  def unreadOf(n: str): Set[str] = listings.get(n).unread

  // A session a live viewer shows is never touched.
  val ViewedUntouched = plan.forall(r => not(viewed.contains(r.session)))

  // A claude-<pid> session whose process runs is never removed whole.
  val RunningClaudeKept = plan.forall(r => r.whole implies not(claudeRuns(r.session, alive)))

  // The caller's session is never removed whole while it has feedback its agent has not taken.
  val CallerWithUnreadKept = plan.forall(r => (r.whole and r.session == caller) implies unreadOf(r.session) == Set())

  // A doc that feedback not yet taken refers to goes only with its whole session.
  val UnreadDocKept = plan.forall(r => not(r.whole) implies r.docs.intersect(unreadOf(r.session)) == Set())

  // Only docs older than the cutoff go, and a session goes whole only when nothing in it is newer.
  val OnlyOld = plan.forall(r =>
    r.docs.forall(d => listings.get(r.session).docs.get(d) < CUTOFF)
    and (r.whole implies listings.get(r.session).feedbackOrMeta < CUTOFF)
  )

  // A whole removal takes every doc, a partial one takes at least one, and a session appears at most once.
  val WellFormed = plan.forall(r =>
    listings.keys().contains(r.session)
    and (if (r.whole) r.docs == listings.get(r.session).docs.keys() else r.docs.size() > 0)
    and plan.forall(q => q.session == r.session implies q == r)
  )

  // Nothing idle is left behind: a session no rule protects goes whole once it is idle,
  // and an old doc no rule protects goes with or without its session.
  val IdleGoes = listings.keys().forall(n => {
    val s = listings.get(n)
    val protected = viewed.contains(n) or claudeRuns(n, alive) or (n == caller and s.unread.size() > 0)
    val oldFree = s.docs.keys().filter(d => s.docs.get(d) < CUTOFF and not(s.unread.contains(d)))
    and {
      (not(protected) and lastActivity(s) < CUTOFF) implies plan.exists(r => r.session == n and r.whole),
      not(viewed.contains(n)) implies oldFree.forall(d => plan.exists(r => r.session == n and r.docs.contains(d))),
    }
  })

  val Rules = ViewedUntouched and RunningClaudeKept and CallerWithUnreadKept and UnreadDocKept and OnlyOld and WellFormed and IdleGoes

  run idleSessionGoesWholeTest =
    given(Map("here" -> listingOf(0, 0, 0, false, false)), Set(), Set(), "elsewhere")
      .expect(plan == Set({ session: "here", whole: true, docs: DOCS }))

  run recentActivityKeepsSessionButNotOldDocsTest =
    given(Map("here" -> listingOf(0, 1, 1, false, false)), Set(), Set(), "elsewhere")
      .expect(plan == Set({ session: "here", whole: false, docs: Set("d0") }))

  run viewedSessionIsLeftAloneTest =
    given(Map("here" -> listingOf(0, 0, 0, false, false)), Set("here"), Set(), "elsewhere")
      .expect(plan == Set())

  run runningClaudeLosesOnlyOldDocsTest =
    given(Map("claude-1" -> listingOf(0, 0, 0, false, false)), Set(), Set(1), "elsewhere")
      .expect(plan == Set({ session: "claude-1", whole: false, docs: DOCS }))
      .then(given(Map("claude-1" -> listingOf(0, 0, 0, false, false)), Set(), Set(), "elsewhere"))
      .expect(plan == Set({ session: "claude-1", whole: true, docs: DOCS }))

  run callerUnreadKeepsSessionAndItsDocTest =
    given(Map("here" -> listingOf(0, 0, 0, false, true)), Set(), Set(), "here")
      .expect(plan == Set({ session: "here", whole: false, docs: Set("d0") }))
      .then(given(Map("here" -> listingOf(0, 0, 0, false, true)), Set(), Set(), "elsewhere"))
      .expect(plan == Set({ session: "here", whole: true, docs: DOCS }))

  run unreadOldDocStaysInLiveSessionTest =
    given(Map("here" -> listingOf(0, 1, 1, true, false)), Set(), Set(), "elsewhere")
      .expect(plan == Set())

  run sessionWithoutDocsGoesWholeTest =
    given(Map("here" -> listingOf(ABSENT, ABSENT, 0, false, false)), Set(), Set(), "elsewhere")
      .expect(plan == Set({ session: "here", whole: true, docs: Set() }))
}
