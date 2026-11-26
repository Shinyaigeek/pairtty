// One session's feedback as the store's callers see it, one action per call:
// the viewer's appendFeedback, an agent's takeFeedback and peekFeedbackQuietly,
// and clearSession. Items are numbered in the order the viewer sends them.
// packages/store/test/feedback.conformance.test.ts replays traces of this spec
// against the real store and compares after every step.
module feedbackLog {
  pure val MAX_ITEMS = 4

  // Items in feedback.jsonl, oldest first.
  var log: List[int]
  // How many of them have been handed out.
  var taken: int
  // The number the next item gets.
  var sent: int
  // Every item an agent received, in the order it received them.
  var delivered: List[int]
  // Items removed by clearSession before anyone took them.
  var cleared: Set[int]
  // What the last call returned to its caller.
  var returned: List[int]

  val pending = log.slice(taken, log.length())

  def has(l: List[int], x: int): bool = l.foldl(false, (found, y) => found or y == x)

  action init = all {
    log' = [],
    taken' = 0,
    sent' = 0,
    delivered' = [],
    cleared' = Set(),
    returned' = [],
  }

  action send = all {
    sent < MAX_ITEMS,
    log' = log.append(sent),
    sent' = sent + 1,
    returned' = [],
    taken' = taken,
    delivered' = delivered,
    cleared' = cleared,
  }

  action take = all {
    returned' = pending,
    delivered' = delivered.concat(pending),
    taken' = log.length(),
    log' = log,
    sent' = sent,
    cleared' = cleared,
  }

  action peek = all {
    returned' = pending,
    log' = log,
    taken' = taken,
    sent' = sent,
    delivered' = delivered,
    cleared' = cleared,
  }

  action clear = all {
    cleared' = cleared.union(pending.foldl(Set(), (s, x) => s.union(Set(x)))),
    log' = [],
    taken' = 0,
    returned' = [],
    sent' = sent,
    delivered' = delivered,
  }

  action step = any { send, take, peek, clear }

  // No item reaches an agent twice.
  val AtMostOnce = delivered.indices().forall(i => delivered.indices().forall(j => i != j implies delivered[i] != delivered[j]))

  // Agents receive items in the order the viewer sent them.
  val InOrder = delivered.indices().forall(i => i == 0 or delivered[i - 1] < delivered[i])

  // Every item sent was delivered, is still pending, or was cleared.
  val NoLoss = 0.to(sent - 1).forall(x => has(delivered, x) or has(pending, x) or cleared.contains(x))

  run takeHandsOutEachItemOnceTest =
    init.then(send).then(send).then(take).then(send).then(take).then(take)
      .expect(delivered == [0, 1, 2] and returned == [])

  run peekLeavesItemsPendingTest =
    init.then(send).then(peek).then(peek).then(take)
      .expect(delivered == [0])

  run clearDropsPendingAndStartsOverTest =
    init.then(send).then(send).then(take).then(send).then(clear).then(send).then(take)
      .expect(delivered == [0, 1, 3] and cleared == Set(2))
}
