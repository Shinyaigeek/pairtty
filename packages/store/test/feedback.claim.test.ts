import { expect, mock, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The interleavings below need one consumer to run while another is between two
// syscalls. takeFeedback is synchronous, so the second consumer runs inside a
// hook on the first one's file write.
const { writeFileSync, utimesSync, mkdtempSync } = fs;
let onWrite: ((path: string) => void) | null = null;
mock.module("node:fs", () => ({
  ...fs,
  writeFileSync(path: fs.PathOrFileDescriptor, ...rest: unknown[]) {
    const hook = onWrite;
    if (hook && typeof path === "string" && !path.endsWith(".lock")) {
      onWrite = null;
      hook(path);
    }
    return (writeFileSync as (...a: unknown[]) => void)(path, ...rest);
  },
}));
const store = await import("../src/store.ts");

function freshSession() {
  process.env.PAIRTTY_HOME = mkdtempSync(join(tmpdir(), "pairtty-claim-"));
  return store.session("s");
}

const item = (text: string) => ({ docId: "d" as never, kind: "ask" as const, text, at: "2026-11-26T00:00:00Z" });

test("AtMostOnce holds: a consumer that stalls past the stale-lock age while claiming does not hand out the same feedback twice", () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  let second: unknown[] = [];
  onWrite = () => {
    // The first consumer has read the cursor and the new lines and is about to
    // record how far it read. It stalls here for more than two seconds.
    const old = new Date(Date.now() - 60_000);
    try {
      utimesSync(`${ch.cursor}.lock`, old, old);
    } catch {}
    second = store.takeFeedback(ch);
  };
  const first = store.takeFeedback(ch);
  expect([...first, ...second].map((f) => (f as { text: string }).text)).toEqual(["one"]);
});

test("NoLoss holds: feedback appended while one consumer is claiming is left for the next take", () => {
  const ch = freshSession();
  store.appendFeedback(ch, item("one"));
  onWrite = () => store.appendFeedback(ch, item("two"));
  const first = store.takeFeedback(ch);
  const next = store.takeFeedback(ch);
  expect([...first, ...next].map((f) => (f as { text: string }).text)).toEqual(["one", "two"]);
});
