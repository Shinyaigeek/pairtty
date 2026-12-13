import { runAction } from "@pairtty/ui/action/action.usecase";
import type { Effect, State } from "../src/state/state.model.ts";
import { reduce } from "../src/state/state.usecase.ts";

/** Performs each `act` effect as the viewer loop does and feeds its outcome back, so a test sees what is emitted. */
export async function settle(r: { state: State; effects: Effect[] }): Promise<{ state: State; effects: Effect[] }> {
  let state = r.state;
  const effects: Effect[] = [];
  for (const e of r.effects) {
    if (e.type !== "act") {
      effects.push(e);
      continue;
    }
    const next = reduce(state, {
      type: "acted",
      act: e,
      outcome: await runAction(e.source, state.doc?.id === e.docId ? state.vars : e.vars, e.statementId, e.answer),
    });
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}

export const sent = async (r: { state: State; effects: Effect[] }) => (await settle(r)).effects;
