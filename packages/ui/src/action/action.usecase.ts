import { isElementNode, isReactiveAssign, type ActionEvent, type ActionPlan, type ElementNode, type Library } from "@openuidev/lang-core";
import { createRendererRuntime } from "@openuidev/lang-core/runtime";
import type { StatementId } from "@pairtty/store/doc/doc.model";
import { library } from "../registry.view.tsx";
import { answerText, type Answer, type Outcome, type Vars } from "./action.model.ts";

function find(v: unknown, id: StatementId): ElementNode | null {
  if (Array.isArray(v)) {
    for (const x of v) {
      const el = find(x, id);
      if (el) return el;
    }
    return null;
  }
  if (!isElementNode(v)) return null;
  if (v.statementId === id) return v;
  return find(Object.values(v.props), id);
}

// lang-core stops a plan at a mutation that fails and goes on past a query it refetches.
function toolless(plan: ActionPlan | undefined): string | null {
  const run = plan?.steps.find((s) => s.type === "run");
  if (!run) return null;
  return run.refType === "mutation"
    ? `the action stopped at @Run(${run.statementId}): pairtty calls no tools`
    : `@Run(${run.statementId}) fetched nothing: pairtty calls no tools`;
}

/**
 * Sends `answer` from the Choice or Input `id` through OpenUI's runtime, as react-lang does when a component calls
 * `triggerAction`: the bound `$variable` takes the answer, then the statement's action plan runs against `vars`.
 */
export async function runAction(source: string, vars: Vars, id: StatementId, answer: Answer): Promise<Outcome> {
  const events: ActionEvent[] = [];
  let plan: ActionPlan | undefined;
  const rt = createRendererRuntime({
    library: library as unknown as Library,
    initialState: () => vars,
    // Without onError the runtime writes to the console, which is the viewer's screen.
    callbacks: () => ({ onAction: (e) => events.push(e), onError: () => {} }),
  });
  const outcome = (problem: string | null, now: Vars): Outcome => ({
    vars: now,
    sent: events.flatMap((e) =>
      e.type !== "continue_conversation"
        ? []
        : !plan
          ? [{}]
          : [{ message: e.humanFriendlyMessage, ...(e.params.context !== undefined && { context: e.params.context }) }],
    ),
    urls: events.flatMap((e) => (e.type === "open_url" ? [String(e.params.url)] : [])),
    problem,
  });
  try {
    rt.render(source, false);
    rt.mount();
    rt.commit();
    // The render before the first commit reads every $variable as undefined, so its action plan would carry them so.
    let { view, tree } = rt.render(source, false);
    const bound = find(tree.root, id)?.props.value;
    if (isReactiveAssign(bound)) {
      view.store.set(bound.target, answer);
      ({ view, tree } = rt.render(source, false));
    }
    const el = find(tree.root, id);
    if (!el) return outcome(`\`${id}\` is not drawn`, vars);
    plan = el.props.action as ActionPlan | undefined;
    await view.triggerAction(answerText(answer), undefined, plan);
    const now = Object.fromEntries(Object.entries(view.store.getSnapshot()).filter(([k]) => k.startsWith("$")));
    return outcome(toolless(plan), now);
  } catch (e) {
    return outcome(`the action failed: ${e instanceof Error ? e.message : String(e)}`, vars);
  } finally {
    rt.unmount();
  }
}
