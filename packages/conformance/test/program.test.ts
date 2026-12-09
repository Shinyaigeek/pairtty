// A port of packages/lang-core/src/__tests__/conformance.test.ts of thesysdev/openui (MIT, Copyright Thesys Inc.) to bun:test. The summary and the comparison rules are upstream's, unchanged.
import { afterAll, expect, test } from "bun:test";
import { isDeepStrictEqual } from "node:util";
import * as z from "zod";
import {
  createLibrary,
  createParser,
  createStore,
  createStreamingParser,
  defineComponent,
  evaluate,
  evaluateRoot,
  jsonToOpenUI,
  markReactive,
  mergeStatements,
  parseStructuredRules,
  validate,
  type ElementNode,
  type EvaluationContext,
  type Library,
  type LibraryJSONSchema,
  type OpenUIError,
  type ParseResult,
} from "@openuidev/lang-core";
import { loadFixtures, writeReport } from "../src/fixtures.repository.ts";

type Dict = Record<string, unknown>;
type Call = { description?: string; params: { properties?: Dict } };

const fixtures = loadFixtures();
const spec: {
  root: string;
  schema: { $defs: Record<string, { properties?: Dict }>; functions?: Record<string, Call>; actions?: Record<string, Call> };
  components: Record<string, { signature: string; description: string }>;
} = JSON.parse(fixtures.library);
const schema = spec.schema as unknown as LibraryJSONSchema;

const FUNCTIONS: Record<string, (args: Dict) => unknown> = { Upper: ({ text }) => String(text ?? "").toUpperCase() };

const library: Library = {
  ...createLibrary({
    components: Object.entries(spec.components).map(([name, { signature, description }]) => {
      const bindable = new Set([...signature.matchAll(/(\w+)\??: \$binding</g)].map((m) => m[1]));
      const props = Object.keys(spec.schema.$defs[name]!.properties ?? {}).map((key) => {
        const s = z.any();
        if (bindable.has(key)) markReactive(s);
        return [key, s];
      });
      return defineComponent({ name, description, props: z.object(Object.fromEntries(props)), component: null });
    }),
    root: spec.root,
  }),
  toJSONSchema: () => schema,
};
const functions = Object.fromEntries(Object.entries(spec.schema.functions ?? {}).map(([name, f]) => [name, { ...f, fn: FUNCTIONS[name] }]));
const actionParams = Object.fromEntries(Object.entries(spec.schema.actions ?? {}).map(([name, a]) => [name, Object.keys(a.params.properties ?? {})]));
const json = (v: unknown): unknown => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const same = (a: unknown, b: unknown) => isDeepStrictEqual(json(a), json(b));

type Ev = (ast: unknown) => unknown;

function summarizeAction(s: Dict, ev: Ev): Dict {
  switch (s.type) {
    case "continue_conversation":
      return { action: "ToAssistant", args: s.context == null ? [s.message] : [s.message, s.context] };
    case "open_url":
      return { action: "OpenUrl", args: [s.url] };
    case "set":
      return { action: "Set", args: [s.target, ev(s.valueAST) ?? null] };
    case "reset":
      return { action: "Reset", args: s.targets };
    case "run":
      return { action: "Run", args: [s.statementId] };
    default: {
      const params = (s.params as Dict) ?? {};
      const keys = actionParams[s.name as string] ?? Object.keys(params);
      return { action: s.name, args: keys.map((k) => summarize(params[k], ev)) };
    }
  }
}

function summarize(v: unknown, ev: Ev): unknown {
  if (v == null || typeof v !== "object") return v ?? null;
  if (Array.isArray(v)) return v.map((x) => summarize(x, ev));
  const o = v as Dict;
  if (o.type === "element") {
    const props = Object.entries(o.props as Dict)
      .map(([k, pv]) => [k, summarize(pv, ev)])
      .filter(([, s]) => s !== null);
    return { type: o.typeName, props: Object.fromEntries(props) };
  }
  if (Array.isArray(o.steps)) return { actions: (o.steps as Dict[]).map((s) => summarizeAction(s, ev)) };
  if (o.__reactive === "assign") return { $binding: o.target };
  return Object.fromEntries(Object.entries(o).map(([k, pv]) => [k, summarize(pv, ev)]));
}

function evaluateResult(result: ParseResult) {
  const store = createStore();
  store.initialize(result.stateDeclarations ?? {}, {});
  const ctx: EvaluationContext = {
    getState: (name) => store.get(name) ?? null,
    resolveRef: (name) => {
      const q = result.queryStatements.find((s) => s.statementId === name);
      if (q) return q.defaultsAST ? evaluate(q.defaultsAST, ctx) : null;
      const m = result.mutationStatements.some((s) => s.statementId === name);
      return m ? { status: "idle", data: null, error: null } : null;
    },
    functions,
    actions: schema.actions,
  } as EvaluationContext;
  const runtimeErrors: OpenUIError[] = [];
  const tree = evaluateRoot(result, { ctx, library, store, errors: runtimeErrors } as never);
  const errorObjects = [...result.meta.errors.map((e) => ({ source: "parser", ...e, path: e.path || undefined })), ...runtimeErrors];
  return {
    tree,
    root: summarize(tree, (ast) => evaluate(ast as never, ctx)),
    errors: errorObjects.map(({ code, statementId }) => ({ code, statementId })),
    errorObjects,
    unresolved: result.meta.unresolved,
    orphans: result.meta.orphaned,
    incomplete: result.meta.incomplete,
    state: json(result.stateDeclarations ?? {}),
  };
}

function claims(expected: Dict[], actual: object[]): boolean {
  const pool = [...actual] as Dict[];
  return [...expected]
    .sort((a, b) => Object.keys(b).length - Object.keys(a).length)
    .every((e) => {
      const i = pool.findIndex((a) => Object.entries(e).every(([k, v]) => same(v, a[k] ?? null)));
      return i !== -1 && pool.splice(i, 1).length === 1;
    });
}

const asSet = (xs: unknown) => (Array.isArray(xs) ? [...new Set(xs)].sort() : xs);
const COMPARE: Record<string, (want: unknown, got: unknown) => boolean> = {
  root: same,
  errors: (w, g) => (w as Dict[]).length === (g as Dict[]).length && claims(w as Dict[], g as Dict[]),
  unresolved: (w, g) => same(asSet(w), asSet(g)),
  orphans: (w, g) => same(asSet(w), asSet(g)),
  incomplete: same,
  state: same,
  statements: same,
  errorObjects: (w, g) => claims(w as Dict[], g as Dict[]),
};
const OPTIONAL = ["state", "statements", "errorObjects"];

const parse = (text: string) => createParser(schema, spec.root).parse(text);

function check(id: string, expected: Dict, result: ParseResult, statements?: string[]): string[] {
  const actual: Dict = { ...evaluateResult(result), statements };
  const diffs = Object.entries(COMPARE)
    .filter(([k, ok]) => (k in expected || !OPTIONAL.includes(k)) && !ok(expected[k], actual[k]))
    .map(([k]) => `${k}: expected ${JSON.stringify(expected[k])}, got ${JSON.stringify(actual[k])}`);
  if (id.includes("-roundtrip-") && actual.tree) {
    const text = jsonToOpenUI(actual.tree as ElementNode, library);
    const again = evaluateResult(parse(text)).root;
    if (!same(again, expected.root)) diffs.push(`roundtrip: ${JSON.stringify(text)} parses to ${JSON.stringify(again)}`);
  }
  return diffs;
}

function runProgram(id: string, files: Record<string, string>): string[] {
  const expected = JSON.parse(files["expected.json"]!) as Dict;
  if (files["chunks.json"]) {
    const chunks = JSON.parse(files["chunks.json"]) as string[];
    const parser = createStreamingParser(schema, spec.root);
    chunks.forEach((chunk, i) => parser.push(chunk, i === chunks.length - 1));
    return [
      ...check(id, expected, parser.getResult(true)).map((d) => `streamed ${d}`),
      ...check(id, expected, parse(chunks.join(""))).map((d) => `batch ${d}`),
    ];
  }
  const patch = files["patch.oui"];
  if (patch === undefined) return check(id, expected, parse(files["input.oui"]!));
  const merged = mergeStatements(files["input.oui"]!, patch);
  const statements = merged.split("\n").flatMap((l) => /^(\$?\w+)\s*=(?!=)/.exec(l)?.[1] ?? []);
  return check(id, expected, parse(merged), statements);
}

function runValidation(files: Record<string, string>): string[] {
  const { cases } = JSON.parse(files["validation.json"]!) as { cases: { rules: unknown; value: unknown; valid: boolean }[] };
  return cases.flatMap(({ rules, value, valid }, i) => {
    const error = validate(value, (parseStructuredRules as (r: unknown) => never)(rules));
    return (error === undefined) === valid ? [] : [`case ${i} ${JSON.stringify(rules)} ${JSON.stringify(value)}: got ${JSON.stringify(error)}`];
  });
}

const passed: Record<string, boolean> = {};

for (const c of fixtures.cases)
  test(c.id, () => {
    // A case that throws still gets its row, as a failure.
    passed[c.id] = false;
    const diffs = c.files["validation.json"] ? runValidation(c.files) : runProgram(c.id, c.files);
    passed[c.id] = diffs.length === 0;
    expect(diffs).toEqual([]);
  });

afterAll(() => writeReport("program", passed));

test("the suite runs the lang-core that pairtty ships", async () => {
  const pin = async (pkg: string) => (await Bun.file(new URL(`../../${pkg}/package.json`, import.meta.url)).json()).dependencies["@openuidev/lang-core"];
  expect(await pin("conformance")).toBe(await pin("ui"));
});
