import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quintTraces, type Step } from "./conformance/itf.ts";
import { appendFeedback, peekFeedbackQuietly, takeFeedback } from "../src/feedback/feedback.repository.ts";
import { clearSession, session } from "../src/session/session.repository.ts";
import type { Session } from "../src/session/session.model.ts";
import type { Feedback } from "../src/feedback/feedback.model.ts";

const SPEC = "formal/quint/FeedbackLog/feedbackLog.qnt";

const item = (n: number): Feedback => ({ docId: "d" as never, kind: "ask", text: String(n), at: "2026-11-26T00:00:00Z" });
const numbers = (items: Feedback[]) => items.map((f) => Number((f as { text: string }).text));

function apply(ch: Session, step: Step): number[] {
  switch (step.action) {
    case "send":
      appendFeedback(ch, item((step.state.sent as number) - 1));
      return [];
    case "take":
      return numbers(takeFeedback(ch));
    case "peek":
      return numbers(peekFeedbackQuietly(ch));
    case "clear":
      clearSession(ch);
      return [];
    default:
      throw new Error(`no mapping for action ${step.action}`);
  }
}

test("the store hands out, keeps and clears feedback as the FeedbackLog spec does", () => {
  const traces = quintTraces(SPEC, "feedbackLog", { seed: "0x70616972747479", traces: 200, steps: 20 });
  expect(traces.length).toBe(200);
  for (const [t, trace] of traces.entries()) {
    process.env.PAIRTTY_HOME = mkdtempSync(join(tmpdir(), "pairtty-conf-"));
    const ch = session("s");
    const done: string[] = [];
    for (const step of trace.slice(1)) {
      done.push(step.action);
      const where = `trace ${t}, after ${done.join(" → ")}`;
      const returned = apply(ch, step);
      const pending = numbers(peekFeedbackQuietly(ch));
      expect({ where, returned, pending }).toEqual({
        where,
        returned: step.state.returned as number[],
        pending: (step.state.log as number[]).slice(step.state.taken as number),
      });
    }
  }
});
