import { expect, test } from "bun:test";
import { quintTraces } from "./conformance/itf.ts";
import { planPrune, type Removal, type SessionListing } from "../src/prune/prune.repository.ts";
import type { DocId } from "../src/doc/doc.model.ts";

const SPEC = "formal/quint/PrunePlan/prunePlan.qnt";

type Listing = { docs: Map<string, number>; feedbackOrMeta: number; unread: Set<string> };
type SpecRemoval = { session: string; whole: boolean; docs: Set<string> };

const DAY = 86_400_000;
const NOW = 100 * DAY;
const OLDER_THAN = 7 * DAY;
const CUTOFF = NOW - OLDER_THAN;
// The spec's time 0 is older than the cutoff; its time 1 is the cutoff itself, which is not older (formal/decisions/0004).
const ms = (t: number) => (t === 0 ? CUTOFF - DAY : CUTOFF);

const normal = (removals: { session: string; whole: boolean; docs: Iterable<string> }[]) =>
  removals.map((r) => ({ session: r.session, whole: r.whole, docs: [...r.docs].sort() })).sort((a, b) => a.session.localeCompare(b.session));

test("planPrune removes what the PrunePlan spec removes", () => {
  const traces = quintTraces(SPEC, "prunePlan", { seed: "0x70616972747479", traces: 300, steps: 20 });
  expect(traces.length).toBe(300);
  for (const [t, trace] of traces.entries()) {
    for (const [i, step] of trace.entries()) {
      const s = step.state;
      const listings: SessionListing[] = [...(s.listings as Map<string, Listing>)].map(([name, l]) => ({
        name,
        docs: [...l.docs].map(([id, time]) => ({ id: id as DocId, mtimeMs: ms(time) })),
        feedbackOrMetaMs: ms(l.feedbackOrMeta),
        unreadFeedbackDocs: [...l.unread] as DocId[],
      }));
      const alive = s.alive as Set<number>;
      const plan: Removal[] = planPrune(listings, {
        now: NOW,
        olderThanMs: OLDER_THAN,
        callerSession: s.caller as string,
        viewedSessions: s.viewed as Set<string>,
        alive: (pid) => alive.has(pid),
      });
      const where = `trace ${t}, state ${i}: ${JSON.stringify({ listings, viewed: [...(s.viewed as Set<string>)], alive: [...alive], caller: s.caller })}`;
      expect({ where, plan: normal(plan) }).toEqual({ where, plan: normal([...(s.plan as Set<SpecRemoval>)]) });
    }
  }
});
