import { expect, test } from "bun:test";
import { freshSession, item, store, texts } from "./hold.ts";

const pending = (ch: ReturnType<typeof freshSession>) => texts(store.peekFeedbackQuietly(ch));

test("NoLossOnCancel holds: a cancel read in the same task as the call takes nothing", async () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  const stop = new AbortController();
  // The MCP server reads the call and its cancel from one chunk of stdin: both lines run before any timer.
  const wait = store.waitFeedback(ch, 5000, { signal: stop.signal });
  stop.abort();
  expect(await wait).toEqual([]);
  expect(pending(ch)).toEqual(["one"]);
});

test("NoLossOnCancel holds: a cancel already on a pipe when the wait peeks is read before the take", async () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  const stop = new AbortController();
  const client = Bun.spawn(["sh", "-c", "printf cancel"], { stdout: "pipe" });
  void (async () => {
    for await (const _ of client.stdout) stop.abort();
  })();
  // Block the thread until the client has written its line, so it is on the pipe and unread when the wait starts.
  Bun.sleepSync(200);
  expect(stop.signal.aborted).toBe(false);
  expect(await store.waitFeedback(ch, 5000, { signal: stop.signal })).toEqual([]);
  expect(pending(ch)).toEqual(["one"]);
});

test("AtMostOnce holds: a take between the waiter's peek and its own take hands each item out once", async () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  const stop = new AbortController();
  const wait = store.waitFeedback(ch, 5000, { signal: stop.signal });
  // The waiter has peeked and sleeps before its take; `pairtty feedback` takes now.
  const cli = texts(store.takeFeedback(ch));
  setTimeout(() => store.appendFeedback(ch, item("two")), 150);
  const waiter = texts(await wait);
  await Bun.sleep(200);
  const left = texts(store.takeFeedback(ch));
  expect([...cli, ...waiter, ...left].sort()).toEqual(["one", "two"]);
});

test("a wait that times out returns no items, and feedback sent after it stays pending", async () => {
  const ch = freshSession();
  const stop = new AbortController();
  expect(await store.waitFeedback(ch, 50, { signal: stop.signal })).toEqual([]);
  store.appendFeedback(ch, item("late"));
  expect(pending(ch)).toEqual(["late"]);
});

test("a wait cancelled while it polls returns no items, and feedback sent after it stays pending", async () => {
  const ch = freshSession();
  const stop = new AbortController();
  const wait = store.waitFeedback(ch, 5000, { signal: stop.signal });
  setTimeout(() => stop.abort(), 150);
  expect(await wait).toEqual([]);
  store.appendFeedback(ch, item("late"));
  await Bun.sleep(150);
  expect(pending(ch)).toEqual(["late"]);
});

test("a peeking wait returns the pending items and leaves them for the next take", async () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  expect(texts(await store.waitFeedback(ch, 5000, { consume: false }))).toEqual(["one"]);
  expect(texts(store.takeFeedback(ch))).toEqual(["one"]);
});
