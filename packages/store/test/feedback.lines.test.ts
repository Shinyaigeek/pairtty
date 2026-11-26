import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { between, freshSession, item, real, store, texts } from "./hold.ts";

const line = (text: string) => JSON.stringify(item(text)) + "\n";

test("AtMostOnce holds: a consumer that read the log's size before another consumer claimed newer feedback does not hand an item out twice", () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  let second: unknown[] = [];
  // The first consumer has read the log's size and is about to read the last claim. The user sends "two", and a second consumer takes both.
  between(
    "readdirSync",
    (p) => p === ch.claims,
    () => {
      store.appendFeedback(ch, item("two"));
      second = store.takeFeedback(ch);
    },
  );
  const first = store.takeFeedback(ch);
  const next = store.takeFeedback(ch);
  expect(texts([...second, ...first, ...next])).toEqual(["one", "two"]);
});

test("WholeLines holds: a line that reached the log only in part is not taken until its newline arrives", () => {
  const ch = freshSession();
  const two = line("two");
  real.mkdirSync(ch.dir, { recursive: true });
  real.appendFileSync(ch.feedback, line("one") + two.slice(0, 10));
  expect(texts(store.takeFeedback(ch))).toEqual(["one"]);
  expect(texts(store.takeFeedback(ch))).toEqual([]);
  real.appendFileSync(ch.feedback, two.slice(10));
  expect(texts(store.takeFeedback(ch))).toEqual(["two"]);
});

test("NoLoss holds: a malformed line is skipped with one warning and does not hold back the lines after it", () => {
  const ch = freshSession();
  real.mkdirSync(ch.dir, { recursive: true });
  real.appendFileSync(ch.feedback, '{"kind": "ask", "te\n' + line("after"));
  const warn = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(texts(store.takeFeedback(ch, false))).toEqual(["after"]);
    expect(texts(store.takeFeedback(ch, false))).toEqual(["after"]);
    expect(texts(store.takeFeedback(ch))).toEqual(["after"]);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
  expect(texts(store.takeFeedback(ch))).toEqual([]);
});

test("WholeLines holds: two viewers appending large lines to one session at once leave every line whole", async () => {
  const ch = freshSession();
  const writers = ["a", "b"].map(
    (who) =>
      Bun.spawn(["bun", join(import.meta.dir, "append-many.ts"), who, "200", "20000"], {
        env: { ...process.env, PAIRTTY_HOME: process.env.PAIRTTY_HOME },
        stderr: "inherit",
      }).exited,
  );
  expect(await Promise.all(writers)).toEqual([0, 0]);
  const got = texts(store.takeFeedback(ch)).map((t) => t.split(":").slice(0, 2).join(":"));
  const sent = ["a", "b"].flatMap((who) => Array.from({ length: 200 }, (_, n) => `${who}:${n}`));
  expect(got.sort()).toEqual(sent.sort());
});
