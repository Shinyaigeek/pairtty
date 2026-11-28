import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { between, freshSession, real, store } from "./hold.ts";
import type { Doc, DocId } from "../src/doc/doc.model.ts";

const doc = (id: string, title = "t"): Doc => ({
  id: id as DocId,
  session: "s",
  title,
  source: "root = Text(1)",
  baseDir: "/",
  createdAt: "2026-11-26T00:00:00Z",
});

test("NoFailure holds: a show whose docs/ a clear removed before it wrote the doc does not throw", () => {
  const ch = freshSession();
  between(
    "writeFileSync",
    (p) => p.startsWith(ch.docs) && p.endsWith(".tmp"),
    () => store.clearSession(ch),
  );
  expect(() => store.saveDoc(ch, doc("d"))).not.toThrow();
  expect(store.listDocs(ch)).toEqual(["d" as DocId]);
});

test("NoFailure holds: a show whose temporary file a clear removed before the rename does not throw", () => {
  const ch = freshSession();
  between(
    "renameSync",
    (p) => p.startsWith(ch.docs) && p.endsWith(".tmp"),
    () => store.clearSession(ch),
  );
  expect(() => store.saveDoc(ch, doc("d"))).not.toThrow();
  expect(store.loadDoc(ch, "d" as DocId)?.title).toBe("t");
});

test("NoTornRead holds: a viewer loading a doc while another process rewrites it gets the old or the new version, never part of one", () => {
  const ch = freshSession();
  store.saveDoc(ch, { ...doc("d", "1"), source: "1".repeat(200000) });
  const done = join(process.env.PAIRTTY_HOME!, "done");
  const writer = Bun.spawn(["bun", join(import.meta.dir, "save-many.ts"), "300", "200000", done], { env: process.env, stderr: "inherit" });
  const seen = new Map<string, number>();
  const deadline = Date.now() + 30_000;
  while (!real.existsSync(done) && Date.now() < deadline) {
    const d = store.loadDoc(ch, "d" as DocId);
    const what = d === null ? "unreadable" : d.source === d.title!.repeat(200000) ? d.title! : "mixed";
    seen.set(what, (seen.get(what) ?? 0) + 1);
    expect(store.listDocs(ch)).toEqual(["d" as DocId]);
  }
  writer.kill();
  expect(real.existsSync(done)).toBe(true);
  expect([...seen.keys()].filter((k) => k !== "0" && k !== "1")).toEqual([]);
});

test("NewestLast holds: docs one process shows within one millisecond list in the order it showed them", () => {
  const now = spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 10, 26));
  try {
    const ids = Array.from({ length: 1300 }, () => store.newDocId());
    expect([...ids].sort()).toEqual(ids);
  } finally {
    now.mockRestore();
  }
});
