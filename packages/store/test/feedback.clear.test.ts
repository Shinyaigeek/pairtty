import { expect, test } from "bun:test";
import { between, freshSession, item, store, texts } from "./hold.ts";

test("NoLoss holds: feedback sent after a clear that ran under a consumer's take is handed out", () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  // The consumer has read "one" and is about to claim it. The agent clears the session, and the user sends "two".
  between(
    "mkdirSync",
    (p) => p === ch.claims,
    () => {
      store.clearSession(ch);
      store.appendFeedback(ch, item("two"));
    },
  );
  const first = store.takeFeedback(ch);
  const next = store.takeFeedback(ch);
  expect(texts([...first, ...next])).toEqual(["two"]);
});

test("NoFailure holds: a clear between a consumer's read and its claim does not make the take throw", () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  between(
    "writeFileSync",
    (p) => p.startsWith(ch.dir) && p.endsWith(".tmp"),
    () => store.clearSession(ch),
  );
  expect(() => store.takeFeedback(ch)).not.toThrow();
  store.appendFeedback(ch, item("two"));
  expect(texts(store.takeFeedback(ch))).toEqual(["two"]);
});
