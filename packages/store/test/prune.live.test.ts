import { expect, test } from "bun:test";
import { join } from "node:path";
import { between, freshSession, item, real, store, texts } from "./hold.ts";
import type { Doc, DocId } from "../src/types.ts";

const { prune } = await import("../src/prune.ts");

const DAY = 86_400_000;
const pruneIdle = () => prune({ olderThanMs: 7 * DAY, callerSession: "elsewhere" });

/** Session `s` with one doc and one feedback item, every file ten days old, so a prune removes it whole. */
function idleSession() {
  const ch = freshSession();
  store.saveDoc(ch, doc("old"));
  store.appendFeedback(ch, item("old"));
  const old = new Date(Date.now() - 10 * DAY);
  for (const f of [ch.meta, ch.feedback, join(ch.docs, "old.json")]) real.utimesSync(f, old, old);
  return ch;
}

const doc = (id: string): Doc => ({ id: id as DocId, session: "s", source: 'root = Text("hi")', baseDir: "/", createdAt: "2026-11-26T00:00:00Z" });
const isTmp = (p: string) => p.endsWith(".tmp");

test("NoFailure holds: a prune between saveDoc's mkdir and its first write does not make the show throw", () => {
  const ch = idleSession();
  between("writeFileSync", (p) => p.startsWith(ch.meta) && isTmp(p), pruneIdle);
  expect(() => store.saveDoc(ch, doc("new"))).not.toThrow();
  expect(store.loadDoc(ch, "new" as DocId)?.id).toBe("new" as DocId);
});

test("NoFailure holds: a prune that removes meta.json's tmp before saveDoc renames it does not make the show throw", () => {
  const ch = idleSession();
  between("renameSync", (p) => p.startsWith(ch.meta) && isTmp(p), pruneIdle);
  expect(() => store.saveDoc(ch, doc("new"))).not.toThrow();
  expect(store.loadDoc(ch, "new" as DocId)?.id).toBe("new" as DocId);
});

test("NoFailure holds: a prune between a take's mkdir of claims/ and its claim tmp does not make the take throw", () => {
  const ch = idleSession();
  between("writeFileSync", (p) => isTmp(p), pruneIdle);
  expect(() => store.takeFeedback(ch)).not.toThrow();
});

test("NoFailure holds: a prune between a take's claim tmp and its link does not make the take throw", () => {
  const ch = idleSession();
  between("linkSync", (p) => isTmp(p), pruneIdle);
  expect(() => store.takeFeedback(ch)).not.toThrow();
});

test("NoFailure holds: a prune that removes the log while a take opens it does not make the take throw", () => {
  const ch = idleSession();
  between("openSync", (p) => p === ch.feedback, pruneIdle);
  expect(() => store.takeFeedback(ch)).not.toThrow();
});

test("NoFailure holds: a prune between the viewer's mkdir and its append does not lose or fail the send", () => {
  const ch = idleSession();
  between("appendFileSync", (p) => p === ch.feedback, pruneIdle);
  expect(() => store.appendFeedback(ch, item("new"))).not.toThrow();
  expect(texts(store.takeFeedback(ch))).toEqual(["new"]);
});

test("DrawnDocKept holds: a new doc drawn right after the prune re-lists the session stays", () => {
  const ch = idleSession();
  between(
    "rmSync",
    (p) => p === join(ch.docs, "old.json"),
    () => store.saveDoc(ch, doc("new")),
  );
  pruneIdle();
  expect(store.loadDoc(ch, "new" as DocId)?.id).toBe("new" as DocId);
});

test("DrawnDocKept violates: a doc the agent replaces right after the prune re-lists the session is removed", () => {
  const ch = idleSession();
  between(
    "rmSync",
    (p) => p === join(ch.docs, "old.json"),
    () => store.saveDoc(ch, doc("old")),
  );
  pruneIdle();
  expect(store.loadDoc(ch, "old" as DocId)).toBeNull();
});

test("NoLoss violates: feedback the user sends right after the prune re-lists the session is removed with it", () => {
  const ch = idleSession();
  between(
    "rmSync",
    (p) => p === join(ch.docs, "old.json"),
    () => store.appendFeedback(ch, item("new")),
  );
  pruneIdle();
  expect(store.takeFeedback(ch)).toEqual([]);
});
