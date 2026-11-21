import { afterAll, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatDuration, parseDuration, planPrune, prune, type PruneContext, type SessionListing } from "../src/prune.ts";
import type { DocId } from "../src/types.ts";

const DAY = 86_400_000;
const NOW = 100 * DAY;
const ctx: PruneContext = { now: NOW, olderThanMs: 7 * DAY, current: "here", shown: new Set(), alive: () => false };

/** A session whose docs were written `ages` days ago. */
const listing = (name: string, ages: number[], extra: Partial<SessionListing> = {}): SessionListing => ({
  name,
  docs: ages.map((age, i) => ({ id: `d${i}` as DocId, mtimeMs: NOW - age * DAY })),
  touchedMs: Math.min(...ages.map((a) => NOW - a * DAY)),
  pending: [],
  ...extra,
});

test("a session idle for longer than the age goes whole", () => {
  expect(planPrune([listing("old", [9, 8])], ctx)).toEqual([{ session: "old", docs: "all" }]);
});

test("a session with recent activity loses only its old docs", () => {
  expect(planPrune([listing("busy", [9, 1])], ctx)).toEqual([{ session: "busy", docs: ["d0" as DocId] }]);
  expect(planPrune([listing("fresh", [2, 1])], ctx)).toEqual([]);
});

test("recent feedback or meta.json keeps a session with only old docs", () => {
  expect(planPrune([listing("answered", [9], { touchedMs: NOW - DAY })], ctx)).toEqual([{ session: "answered", docs: ["d0" as DocId] }]);
});

test("a session a live viewer shows is left alone", () => {
  expect(planPrune([listing("watched", [30, 20])], { ...ctx, shown: new Set(["watched"]) })).toEqual([]);
});

test("a claude-<pid> session stays while its process runs, and goes once it is dead", () => {
  const s = listing("claude-42", [30, 20]);
  expect(planPrune([s], { ...ctx, alive: (pid) => pid === 42 })).toEqual([{ session: "claude-42", docs: ["d0" as DocId, "d1" as DocId] }]);
  expect(planPrune([s], ctx)).toEqual([{ session: "claude-42", docs: "all" }]);
});

test("the current session's unconsumed feedback keeps it and the doc it answers", () => {
  const s = listing("here", [30, 20], { pending: ["d1" as DocId] });
  expect(planPrune([s], ctx)).toEqual([{ session: "here", docs: ["d0" as DocId] }]);
  expect(planPrune([{ ...s, name: "elsewhere" }], ctx)).toEqual([{ session: "elsewhere", docs: "all" }]);
});

test("a live session keeps an old doc that unconsumed feedback refers to", () => {
  expect(planPrune([listing("busy", [9, 1], { pending: ["d0" as DocId] })], ctx)).toEqual([]);
});

test("durations", () => {
  expect([parseDuration("30m"), parseDuration("12h"), parseDuration("7d")]).toEqual([30 * 60_000, 12 * 3_600_000, 7 * DAY]);
  for (const bad of ["0d", "7", "1w", "-1d", "1.5h", " 7d"]) expect(parseDuration(bad)).toBeNull();
  expect(["30m", "12h", "7d", "90m", "36h"].map((d) => formatDuration(parseDuration(d)!))).toEqual(["30m", "12h", "7d", "90m", "36h"]);
});

const home = mkdtempSync(join(tmpdir(), "pairtty-prune-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

function doc(session: string, id: string, ageDays: number) {
  const dir = join(home, session, "docs");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${id}.json`);
  writeFileSync(path, "{}");
  const t = new Date(Date.now() - ageDays * DAY);
  utimesSync(path, t, t);
}

test("a dry run removes nothing, a real run removes what it listed, and a second run finds nothing", () => {
  process.env.PAIRTTY_HOME = home;
  doc("stale", "a", 10);
  doc("stale", "b", 9);
  writeFileSync(join(home, "stale", "notes.txt"), "not pairtty's");
  doc("busy", "old", 10);
  doc("busy", "new", 0);
  appendFileSync(join(home, "busy", "feedback.jsonl"), JSON.stringify({ docId: "old", kind: "ask", text: "?", at: "" }) + "\n");
  mkdirSync(join(home, "viewers"));
  const opts = { olderThanMs: 7 * DAY, current: "busy" };

  const planned = prune({ ...opts, dryRun: true });
  expect(planned.map((p) => [p.session, p.whole, [...p.docs].sort()])).toEqual([["stale", true, ["a" as DocId, "b" as DocId]]]);
  expect(readdirSync(join(home, "stale", "docs")).sort()).toEqual(["a.json", "b.json"]);

  expect(prune(opts)).toEqual(planned);
  expect(readdirSync(join(home, "stale"))).toEqual(["notes.txt"]);
  expect(readdirSync(join(home, "busy", "docs")).sort()).toEqual(["new.json", "old.json"]);
  expect(existsSync(join(home, "viewers"))).toBe(true);

  expect(prune(opts)).toEqual([]);
});
