import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { freshSession, pruning, real } from "./hold.ts";

const DAY = 86_400_000;
const home = () => process.env.PAIRTTY_HOME!;
const opts = { olderThanMs: 7 * DAY, callerSession: "nobody" };

function backdated(path: string, content: string | null, ageDays: number) {
  real.mkdirSync(join(path, ".."), { recursive: true });
  if (content === null) real.mkdirSync(path, { recursive: true });
  else real.writeFileSync(path, content);
  const t = new Date(Date.now() - ageDays * DAY);
  real.utimesSync(path, t, t);
}

const meta = (session: string, ageDays = 10) => backdated(join(home(), session, "meta.json"), JSON.stringify({ cwd: "/" }), ageDays);

test("prune finds nothing to do in a home that does not exist", () => {
  freshSession();
  real.rmSync(home(), { recursive: true });
  expect(pruning.prune(opts)).toEqual([]);
});

test("a session with meta.json and no docs directory goes whole once idle", () => {
  freshSession();
  meta("nodocs");
  expect(pruning.prune(opts)).toEqual([{ session: "nodocs", whole: true, docs: [] }]);
  expect(real.existsSync(join(home(), "nodocs"))).toBe(false);
});

test("a directory whose meta.json is not JSON, or whose name is not a session name, is not pairtty's", () => {
  freshSession();
  backdated(join(home(), "torn", "meta.json"), "{", 10);
  meta("not a session");
  backdated(join(home(), "not a session", "docs", "a.json"), "{}", 10);
  expect(pruning.prune(opts)).toEqual([]);
  expect(real.readdirSync(join(home(), "torn"))).toEqual(["meta.json"]);
  expect(real.readdirSync(join(home(), "not a session", "docs"))).toEqual(["a.json"]);
});

test("a session whose feedback cannot be read is kept", () => {
  freshSession();
  meta("odd");
  backdated(join(home(), "odd", "docs", "a.json"), "{}", 10);
  backdated(join(home(), "odd", "feedback.jsonl"), null, 10);
  expect(pruning.prune(opts)).toEqual([]);
  expect(real.readdirSync(join(home(), "odd", "docs"))).toEqual(["a.json"]);
});

test("a session prune cannot remove is reported and left out of the result, and the rest still go", () => {
  freshSession();
  meta("stuck");
  backdated(join(home(), "stuck", "docs", "a.json"), null, 10);
  meta("stale");
  backdated(join(home(), "stale", "docs", "b.json"), "{}", 10);
  const err = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(pruning.prune(opts).map((r) => r.session)).toEqual(["stale"]);
    expect(err.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringMatching(/^pairtty: could not prune session stuck: /)]);
  } finally {
    err.mockRestore();
  }
  expect(real.existsSync(join(home(), "stuck", "docs", "a.json"))).toBe(true);
  expect(real.existsSync(join(home(), "stale"))).toBe(false);
});

test("the daily prune is claimed once a day, and not at all when the home cannot be written", () => {
  freshSession();
  real.mkdirSync(home(), { recursive: true });
  expect(pruning.claimDailyPrune()).toBe(true);
  expect(pruning.claimDailyPrune()).toBe(false);
  const old = new Date(Date.now() - 2 * DAY);
  real.utimesSync(join(home(), "last-prune"), old, old);
  expect(pruning.claimDailyPrune()).toBe(true);
  real.rmSync(home(), { recursive: true });
  expect(pruning.claimDailyPrune()).toBe(false);
});
