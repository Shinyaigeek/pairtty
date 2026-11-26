import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { between, freshSession, pruning, real } from "./hold.ts";

const DAY = 86_400_000;
const home = () => process.env.PAIRTTY_HOME!;

function idleSession(name: string) {
  const old = new Date(Date.now() - 10 * DAY);
  const dir = join(home(), name);
  for (const [path, content] of [
    [join(dir, "docs", "a.json"), "{}"],
    [join(dir, "meta.json"), JSON.stringify({ cwd: "/" })],
    [join(dir, "claims", "0"), "1"],
  ] as const) {
    real.mkdirSync(join(path, ".."), { recursive: true });
    real.writeFileSync(path, content);
    real.utimesSync(path, old, old);
  }
}

const sessions = () => real.readdirSync(home()).filter((f) => f.startsWith("idle"));
const opts = { olderThanMs: 7 * DAY, callerSession: "nobody" };

test.each([
  ["a doc", "docs/a.json"],
  ["meta.json", "meta.json"],
  ["claims/", "claims"],
])("NoFailure and SameEnd hold: a prune that runs while another removes %s throws nothing and leaves what one prune leaves", (_, part) => {
  freshSession();
  idleSession("idle1");
  idleSession("idle2");
  let second: string[] | null = null;
  between(
    "rmSync",
    (p) => p === join(home(), "idle1", part),
    () => (second = pruning.prune(opts).map((r) => r.session)),
  );
  const err = spyOn(console, "error");
  try {
    const first = pruning.prune(opts).map((r) => r.session);
    expect(err).not.toHaveBeenCalled();
    expect(second).not.toBeNull();
    expect(new Set([...first, ...second!])).toEqual(new Set(["idle1", "idle2"]));
  } finally {
    err.mockRestore();
  }
  expect(sessions()).toEqual([]);
});

test("AtMostOnePrune does not hold: two shows that claim the daily prune at once both start one", () => {
  freshSession();
  real.mkdirSync(home(), { recursive: true });
  let second = false;
  between(
    "writeFileSync",
    (p) => p === join(home(), "last-prune"),
    () => (second = pruning.claimDailyPrune()),
  );
  expect([pruning.claimDailyPrune(), second]).toEqual([true, true]);
  expect(pruning.claimDailyPrune()).toBe(false);
});
