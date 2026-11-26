import { expect, test } from "bun:test";
import { between, freshSession, item, real, store, texts } from "./hold.ts";

test("AtMostOnce holds: a consumer that stalls past the stale-lock age while claiming does not hand out the same feedback twice", () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  let second: unknown[] = [];
  // The first consumer has read the new lines and is about to record how far it read. It stalls here for more than two seconds.
  between(
    "writeFileSync",
    (p) => !p.endsWith(".lock"),
    () => {
      const old = new Date(Date.now() - 60_000);
      try {
        real.utimesSync(`${ch.cursor}.lock`, old, old);
      } catch {}
      second = store.takeFeedback(ch);
    },
  );
  const first = store.takeFeedback(ch);
  expect(texts([...first, ...second])).toEqual(["one"]);
});

test("NoLoss holds: feedback appended while one consumer is claiming is left for the next take", () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  between(
    "writeFileSync",
    (p) => !p.endsWith(".lock"),
    () => store.appendFeedback(ch, item("two")),
  );
  const first = store.takeFeedback(ch);
  const next = store.takeFeedback(ch);
  expect(texts([...first, ...next])).toEqual(["one", "two"]);
});
