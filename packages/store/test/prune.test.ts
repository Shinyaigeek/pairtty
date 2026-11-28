import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { formatDuration, parseDuration, planPrune, type PruneContext, type SessionListing } from "../src/prune/prune.model.ts";
import { prune } from "../src/prune/prune.usecase.ts";
import type { DocId } from "../src/doc/doc.model.ts";

const DAY = 86_400_000;
const NOW = 100 * DAY;
const ctx: PruneContext = { now: NOW, olderThanMs: 7 * DAY, callerSession: "here", viewedSessions: new Set(), alive: () => false };

const listing = (name: string, docAgesDays: number[], extra: Partial<SessionListing> = {}): SessionListing => ({
  name,
  docs: docAgesDays.map((age, i) => ({ id: `d${i}` as DocId, mtimeMs: NOW - age * DAY })),
  feedbackOrMetaMs: Math.min(...docAgesDays.map((a) => NOW - a * DAY)),
  unreadFeedbackDocs: [],
  ...extra,
});

test("a session idle for longer than the age goes whole", () => {
  expect(planPrune([listing("old", [9, 8])], ctx)).toEqual([{ session: "old", whole: true, docs: ["d0" as DocId, "d1" as DocId] }]);
});

test("a session with recent activity loses only its old docs", () => {
  expect(planPrune([listing("busy", [9, 1])], ctx)).toEqual([{ session: "busy", whole: false, docs: ["d0" as DocId] }]);
  expect(planPrune([listing("fresh", [2, 1])], ctx)).toEqual([]);
});

test("recent feedback or meta.json keeps a session with only old docs", () => {
  expect(planPrune([listing("answered", [9], { feedbackOrMetaMs: NOW - DAY })], ctx)).toEqual([{ session: "answered", whole: false, docs: ["d0" as DocId] }]);
});

test("a session a live viewer shows is left alone", () => {
  expect(planPrune([listing("watched", [30, 20])], { ...ctx, viewedSessions: new Set(["watched"]) })).toEqual([]);
});

test("a claude-<pid> session stays while its process runs, and goes once it is dead", () => {
  const s = listing("claude-42", [30, 20]);
  expect(planPrune([s], { ...ctx, alive: (pid) => pid === 42 })).toEqual([{ session: "claude-42", whole: false, docs: ["d0" as DocId, "d1" as DocId] }]);
  expect(planPrune([s], ctx)).toEqual([{ session: "claude-42", whole: true, docs: ["d0" as DocId, "d1" as DocId] }]);
});

test("the current session's unconsumed feedback keeps it and the doc it answers", () => {
  const s = listing("here", [30, 20], { unreadFeedbackDocs: ["d1" as DocId] });
  expect(planPrune([s], ctx)).toEqual([{ session: "here", whole: false, docs: ["d0" as DocId] }]);
  expect(planPrune([{ ...s, name: "elsewhere" }], ctx)).toEqual([{ session: "elsewhere", whole: true, docs: ["d0" as DocId, "d1" as DocId] }]);
});

test("a live session keeps an old doc that unconsumed feedback refers to", () => {
  expect(planPrune([listing("busy", [9, 1], { unreadFeedbackDocs: ["d0" as DocId] })], ctx)).toEqual([]);
});

test("durations", () => {
  expect([parseDuration("30m"), parseDuration("12h"), parseDuration("7d")]).toEqual([30 * 60_000, 12 * 3_600_000, 7 * DAY]);
  for (const bad of ["0d", "7", "1w", "-1d", "1.5h", " 7d"]) expect(parseDuration(bad)).toBeNull();
  expect(["30m", "12h", "7d", "90m", "36h"].map((d) => formatDuration(parseDuration(d)!))).toEqual(["30m", "12h", "7d", "90m", "36h"]);
});

const home = mkdtempSync(join(tmpdir(), "pairtty-prune-"));
const homeBefore = process.env.PAIRTTY_HOME;
beforeAll(() => {
  process.env.PAIRTTY_HOME = home;
});
afterAll(() => {
  if (homeBefore === undefined) delete process.env.PAIRTTY_HOME;
  else process.env.PAIRTTY_HOME = homeBefore;
  rmSync(home, { recursive: true, force: true });
});

function backdated(path: string, content: string, ageDays: number) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  const t = new Date(Date.now() - ageDays * DAY);
  utimesSync(path, t, t);
}

function doc(session: string, id: string, ageDays: number) {
  backdated(join(home, session, "docs", `${id}.json`), "{}", ageDays);
  backdated(join(home, session, "meta.json"), JSON.stringify({ cwd: "/" }), ageDays);
}

test("a dry run removes nothing, a real run removes what it listed, and a second run finds nothing", () => {
  doc("stale", "a", 10);
  doc("stale", "b", 9);
  writeFileSync(join(home, "stale", "notes.txt"), "not pairtty's");
  writeFileSync(join(home, "stale", "docs", "c.json.4242.1700000000000.tmp"), "");
  writeFileSync(join(home, "stale", "cursor.lock"), "");
  doc("busy", "old", 10);
  doc("busy", "new", 0);
  appendFileSync(join(home, "busy", "feedback.jsonl"), JSON.stringify({ docId: "old", kind: "ask", text: "?", at: "" }) + "\n");
  mkdirSync(join(home, "viewers"));
  backdated(join(home, "project", "docs", "openapi.json"), "{}", 10);
  backdated(join(home, "project", "meta.json"), '{"name":"not a pairtty session"}', 10);
  const opts = { olderThanMs: 7 * DAY, callerSession: "busy" };

  const planned = prune({ ...opts, dryRun: true });
  expect(planned.map((p) => [p.session, p.whole, [...p.docs].sort()])).toEqual([["stale", true, ["a" as DocId, "b" as DocId]]]);
  expect(readdirSync(join(home, "stale", "docs")).sort()).toEqual(["a.json", "b.json", "c.json.4242.1700000000000.tmp"]);

  expect(prune(opts)).toEqual(planned);
  expect(readdirSync(join(home, "stale"))).toEqual(["notes.txt"]);
  expect(readdirSync(join(home, "busy", "docs")).sort()).toEqual(["new.json", "old.json"]);
  expect(existsSync(join(home, "viewers"))).toBe(true);
  expect(readdirSync(join(home, "project", "docs"))).toEqual(["openapi.json"]);

  expect(prune(opts)).toEqual([]);
});

const opts = { olderThanMs: 7 * DAY, callerSession: "nobody" };
const pruned = (removals: { session: string }[]) => removals.map((r) => r.session);

function killThrows(code: string, pid: number) {
  return spyOn(process, "kill").mockImplementation((p) => {
    throw Object.assign(new Error(code), { code: p === pid ? code : "ESRCH" });
  });
}

test("prune does not follow a symlinked docs or meta.json out of the home", () => {
  const outside = mkdtempSync(join(tmpdir(), "pairtty-outside-"));
  try {
    backdated(join(outside, "docs", "secret.json"), "{}", 10);
    backdated(join(outside, "docs", "x.1.2.tmp"), "", 10);
    backdated(join(outside, "meta.json"), JSON.stringify({ cwd: "/" }), 10);
    backdated(join(home, "linkeddocs", "meta.json"), JSON.stringify({ cwd: "/" }), 10);
    symlinkSync(join(outside, "docs"), join(home, "linkeddocs", "docs"));
    backdated(join(home, "linkedmeta", "docs", "a.json"), "{}", 10);
    symlinkSync(join(outside, "meta.json"), join(home, "linkedmeta", "meta.json"));

    expect(pruned(prune(opts))).not.toContainAnyValues(["linkeddocs", "linkedmeta"]);
    expect(readdirSync(join(outside, "docs")).sort()).toEqual(["secret.json", "x.1.2.tmp"]);
    expect(readdirSync(join(home, "linkeddocs")).sort()).toEqual(["docs", "meta.json"]);
    expect(readdirSync(join(home, "linkedmeta")).sort()).toEqual(["docs", "meta.json"]);
    expect(readdirSync(join(home, "linkedmeta", "docs"))).toEqual(["a.json"]);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test("a meta.json with a key saveDoc never writes does not make a session", () => {
  backdated(join(home, "tool", "docs", "openapi.json"), "{}", 10);
  backdated(join(home, "tool", "meta.json"), JSON.stringify({ name: "my tool", cwd: "/work", version: 3 }), 10);
  expect(pruned(prune({ ...opts, dryRun: true }))).not.toContain("tool");
  expect(pruned(prune(opts))).not.toContain("tool");
  expect(readdirSync(join(home, "tool", "docs"))).toEqual(["openapi.json"]);
});

test("a viewer run by another user still protects its session", () => {
  doc("watched", "a", 10);
  backdated(join(home, "viewers", "4242.json"), JSON.stringify({ pid: 4242, session: "watched" }), 0);
  const kill = killThrows("EPERM", 4242);
  try {
    expect(pruned(prune(opts))).not.toContain("watched");
  } finally {
    kill.mockRestore();
  }
  expect(existsSync(join(home, "viewers", "4242.json"))).toBe(true);
  expect(readdirSync(join(home, "watched", "docs"))).toEqual(["a.json"]);
  rmSync(join(home, "viewers", "4242.json"));
});

test("a dry run leaves a dead viewer's record, and a real run drops it", () => {
  doc("deadview", "a", 10);
  backdated(join(home, "viewers", "4243.json"), JSON.stringify({ pid: 4243, session: "deadview" }), 0);
  const kill = killThrows("ESRCH", 4243);
  try {
    expect(pruned(prune({ ...opts, dryRun: true }))).toContain("deadview");
    expect(existsSync(join(home, "viewers", "4243.json"))).toBe(true);
    expect(pruned(prune(opts))).toContain("deadview");
    expect(existsSync(join(home, "viewers", "4243.json"))).toBe(false);
  } finally {
    kill.mockRestore();
  }
});

test("prune does not warn about a malformed line in another session's feedback", () => {
  doc("garbled", "a", 10);
  backdated(join(home, "garbled", "feedback.jsonl"), "not json\n", 10);
  const err = spyOn(console, "error");
  try {
    expect(pruned(prune(opts))).toContain("garbled");
    expect(err).not.toHaveBeenCalled();
  } finally {
    err.mockRestore();
  }
});

test("an idle session pairtty opened a viewer pane for goes whole, launch records and all", () => {
  doc("launched", "a", 10);
  backdated(join(home, "launched", "launches", "1"), "0", 10);
  backdated(join(home, "launched", "viewer-launch"), "0", 10);
  expect(pruned(prune(opts))).toContain("launched");
  expect(existsSync(join(home, "launched"))).toBe(false);
});
