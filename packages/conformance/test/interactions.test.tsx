import { afterAll, expect, test } from "bun:test";
import { isDeepStrictEqual } from "node:util";
import { Renderer, type ActionEvent, type OpenUIError } from "@openuidev/react-lang";
import { fixtureLibrary, StateProbe } from "../src/components.view.tsx";
import { loadFixtures, writeReport } from "../src/fixtures.repository.ts";
import { mountHost, settle, type Host } from "../src/host.usecase.tsx";
import { CLEAR_DRAFT, ENTER, leftClick, TAB } from "../src/input.model.ts";

type Dict = Record<string, unknown>;
type Interaction = { click: string } | { type: [string, string] } | { tool: string; result: unknown };
type Case = { interactions: Interaction[]; expected: { events?: Dict[]; state?: Dict; toolCalls?: Dict[] } };

const fixtures = loadFixtures();
const library = fixtureLibrary(JSON.parse(fixtures.library));

const json = (v: unknown) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
const same = (a: unknown, b: unknown) => isDeepStrictEqual(json(a), json(b));
const str = JSON.stringify;

type Variant = { reach(host: Host, id: string): Promise<boolean>; clickReached: string };

const VARIANTS: Record<string, Variant> = {
  mouse: {
    async reach(host, id) {
      const target = host.state().targets.find((t) => t.id === id);
      if (!target) return false;
      await host.feed(leftClick(Math.floor((target.left + target.right - 1) / 2), target.top));
      return true;
    },
    // The press that reached a button clicked it.
    clickReached: "",
  },
  keys: {
    async reach(host, id) {
      for (let presses = host.state().targets.length; host.state().focus !== id && presses > 0; presses--) await host.feed(TAB);
      return host.state().focus === id;
    },
    clickReached: ENTER,
  },
};

async function runInteractions(program: string, { interactions: steps, expected }: Case, variant: keyof typeof VARIANTS): Promise<string[]> {
  const { reach, clickReached } = VARIANTS[variant]!;
  const events: Dict[] = [];
  const toolCalls: Dict[] = [];
  const tools: Record<string, (args: Dict) => Promise<unknown>> = {};
  const setTool = (name: string, result: unknown) => {
    tools[name] = async (args) => (toolCalls.push({ tool: name, args: json(args) }), json(result));
  };
  let state: Dict = {};
  let errors: OpenUIError[] = [];
  let i = 0;
  for (let s = steps[i]; s && "tool" in s; s = steps[++i]) setTool(s.tool, s.result);

  const host = mountHost(
    <Renderer
      response={program}
      library={library}
      isStreaming={false}
      onAction={(e: ActionEvent) => events.push(e as unknown as Dict)}
      onError={(es) => (errors = es)}
      toolProvider={tools}
    >
      <Renderer.DefaultContent />
      <StateProbe onState={(s) => (state = s)} />
    </Renderer>,
  );
  const diffs: string[] = [];
  try {
    await settle();
    for (; i < steps.length; i++) {
      const s = steps[i]!;
      if ("tool" in s) {
        setTool(s.tool, s.result);
        continue;
      }
      const id = "type" in s ? s.type[0] : s.click;
      if (!(await reach(host, id))) {
        diffs.push(`step ${i}: ${variant} input does not reach ${id}`);
        break;
      }
      await host.feed("type" in s ? CLEAR_DRAFT + s.type[1] + ENTER : clickReached);
      await settle();
    }

    const want = expected.events ?? [];
    const eventsOk = want.length === events.length && want.every((w, k) => Object.entries(w).every(([key, v]) => same(v, events[k]![key])));
    if (!eventsOk) diffs.push(`events: expected ${str(want)}, got ${str(json(events))}`);
    for (const [key, v] of Object.entries(expected.state ?? {}))
      if (!same(v, state[key])) diffs.push(`state ${key}: expected ${str(v)}, got ${str(state[key])}`);
    const calls = toolCalls.filter((c, k) => k === 0 || !same(c, toolCalls[k - 1]));
    if (expected.toolCalls && !same(expected.toolCalls, calls)) diffs.push(`toolCalls: expected ${str(expected.toolCalls)}, got ${str(calls)}`);
  } finally {
    host.unmount();
  }
  if (diffs.length && errors.length) diffs.push(`renderer errors: ${str(errors.map((e) => `${e.source}/${e.code}: ${e.message}`))}`);
  return diffs;
}

const passed: Record<string, boolean> = {};

for (const c of fixtures.cases) {
  if (!c.files["interactions.json"]) continue;
  for (const variant of Object.keys(VARIANTS))
    test(`${c.id} by ${variant}`, async () => {
      let ok = false;
      try {
        const diffs = await runInteractions(c.files["input.oui"]!, JSON.parse(c.files["interactions.json"]!), variant);
        ok = diffs.length === 0;
        expect(diffs).toEqual([]);
      } finally {
        passed[c.id] = (passed[c.id] ?? true) && ok;
      }
    });
}

afterAll(() => writeReport("interactions", passed));
