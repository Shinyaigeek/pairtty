import {
  createParser,
  createStore,
  evaluate,
  evaluateRoot,
  isReactiveAssign,
  isReactiveSchema,
  type ElementNode,
  type EvaluationContext,
  type Library,
  type OpenUIError,
  type ParseResult,
  type Store,
} from "@openuidev/lang-core";
import type { z } from "zod";
import type { Components } from "../config/config.model.ts";
import { expand } from "../expand.model.ts";
import { imageFiles } from "../image.repository.ts";
import { library, registry } from "../registry.view.tsx";
import { renderDoc } from "../render/render.view.tsx";
import { didYouMean, expandedSize, issuePath, MAX_EXPANDED, scan, titleOf, type Checked, type LangError } from "./lang.model.ts";

let parser: ReturnType<typeof createParser> | undefined;
const parse = (src: string): ParseResult => (parser ??= createParser(library.toJSONSchema(), "Stack")).parse(src);

const isElement = (v: unknown): v is ElementNode => typeof v === "object" && v !== null && (v as ElementNode).type === "element";

function direct(v: unknown, out: ElementNode[] = []): ElementNode[] {
  if (Array.isArray(v)) for (const x of v) direct(x, out);
  else if (isElement(v)) out.push(v);
  return out;
}

function elements(root: ElementNode): { el: ElementNode; owner: string | undefined }[] {
  const out: { el: ElementNode; owner: string | undefined }[] = [];
  const walk = (el: ElementNode, owner: string | undefined) => {
    const here = el.statementId ?? owner;
    out.push({ el, owner: here });
    for (const p of Object.values(el.props)) for (const child of direct(p)) walk(child, here);
  };
  walk(root, root.statementId);
  return out;
}

// Arguments are checked as the values the viewer draws first: state at its defaults, a query at its defaults, a mutation idle. The viewer calls no tools, so a query and a mutation keep them.
function evaluated(r: ParseResult): { root: ElementNode | null; errors: OpenUIError[]; store: Store } {
  const store = createStore();
  const resolving = new Set<string>();
  store.initialize(r.stateDeclarations ?? {}, {});
  const ctx: EvaluationContext = {
    getState: (name) => store.get(name) ?? null,
    resolveRef: (name) => {
      const q = r.queryStatements.find((s) => s.statementId === name);
      if (q && !resolving.has(name)) {
        resolving.add(name);
        try {
          return q.defaultsAST ? evaluate(q.defaultsAST, ctx) : null;
        } finally {
          resolving.delete(name);
        }
      }
      if (q) return null;
      return r.mutationStatements.some((s) => s.statementId === name) ? { status: "idle", data: null, error: null } : null;
    },
  };
  const errors: OpenUIError[] = [];
  const root = evaluateRoot(r, { ctx, library: library as unknown as Library, store, errors });
  return { root, errors, store };
}

const isPlan = (v: unknown) => typeof v === "object" && v !== null && Array.isArray((v as { steps?: unknown }).steps);

// A `$binding` argument is checked as the value its variable holds, and an action plan lang-core built is taken as it is: zod's `action()` describes only the legacy `{ type }` objects.
function checkable(el: ElementNode, store: Store): { props: Record<string, unknown>; problems: string[] } {
  const shape = (registry[el.typeName]!.props as z.ZodObject).shape;
  const problems: string[] = [];
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(el.props)) {
    if (v == null || isPlan(v)) continue;
    if (!isReactiveSchema(shape[k])) props[k] = v;
    else if (!isReactiveAssign(v)) problems.push(`\`${k}\`: expected a $variable, such as $answer`);
    // The viewer tells a bound statement by the value it draws, so a variable that starts as null would pass for no binding.
    else if (store.get(v.target) == null) problems.push(`\`${k}\`: \`${v.target}\` has no starting value; declare one, e.g. \`${v.target} = ""\``);
    else props[k] = store.get(v.target);
  }
  return { props, problems };
}

const TRIAL_WIDTH = 80;
const ANSWERED = new Set(["Choice", "Input"]);

// Every lang-core error is fatal: lang-core would silently drop the element.
export function check(src: string, opts: { baseDir: string; components?: Components }): Checked {
  const s = scan(src);
  const at = (id: string | undefined) => (id && s.statements.get(id)) || 1;
  const statementAt = (line: number) => Math.max(1, ...[...s.statements.values()].filter((l) => l <= line));
  const c = opts.components;
  const defines = c?.defines ?? new Map();
  const errors: LangError[] = [];
  if (s.tripleQuote) errors.push({ line: s.tripleQuote, message: 'OpenUI Lang has no """ strings; a normal "..." string may span several lines' });
  if (s.namedArg)
    errors.push({
      line: s.namedArg,
      message: "OpenUI Lang has no named arguments (`key: value`); pass arguments by position and use null to skip an optional one",
    });
  if (s.unclosed) errors.push({ line: s.unclosed, message: "unclosed bracket or string starts here" });
  if (errors.length) return { ok: false, errors };

  // A define's body may use a built-in the agent cannot call directly, so only the source as written is checked.
  for (const [name, line] of s.calls)
    if (c && registry[name] && !c.enabled.has(name))
      errors.push({ line: statementAt(line), message: `\`${name}\` is turned off in ${c.from}; run \`pairtty guide\` for the list` });
  const expanded = expand(src, defines);
  if (!expanded.ok) for (const e of expanded.errors) errors.push({ line: statementAt(e.line), message: e.message });
  if (errors.length || !expanded.ok) return { ok: false, errors: dedupe(errors) };

  const callable = [...(c?.enabled ?? Object.keys(registry)), ...defines.keys()];
  const r = parse(expanded.src);
  for (const e of r.meta.errors) {
    if (e.code === "unknown-component") {
      errors.push({
        line: at(e.statementId),
        message: `unknown component \`${e.component}\`${didYouMean(e.component, callable)}; run \`pairtty guide\` for the list`,
      });
    } else if (e.code === "no-root") {
      errors.push({ line: 1, message: "no `root = Component(...)` statement" });
    } else {
      errors.push({ line: at(e.statementId), message: e.message.startsWith(e.component) ? e.message : `${e.component}: ${e.message}` });
    }
  }
  for (const name of r.meta.unresolved) {
    errors.push({ line: s.uses.get(name) ?? 1, message: `\`${name}\` is not defined${didYouMean(name, s.statements.keys())}` });
  }
  if (r.meta.incomplete && !errors.length) errors.push({ line: 1, message: "incomplete program (unclosed bracket or string)" });
  if (!s.statements.has("root") && !errors.length) errors.push({ line: 1, message: "no `root = Component(...)` statement" });
  if (errors.length || !r.root) return { ok: false, errors: dedupe(errors) };

  if (expandedSize([r.root, r.stateDeclarations, r.queryStatements.map((q) => q.defaultsAST)]) > MAX_EXPANDED)
    return {
      ok: false,
      errors: [
        {
          line: at("root"),
          message: `the program grows past ${MAX_EXPANDED} characters once every statement is copied to where it is used; use a statement fewer times`,
        },
      ],
    };

  const tree = evaluated(r);
  for (const e of tree.errors) errors.push({ line: at(e.statementId), message: e.message });
  if (errors.length || !tree.root) return { ok: false, errors: dedupe(errors) };

  for (const { el, owner } of elements(tree.root)) {
    const c = registry[el.typeName]!;
    const { props, problems } = checkable(el, tree.store);
    const parsed = (c.props as z.ZodType).safeParse(props);
    const line = at(owner);
    for (const p of problems) errors.push({ line, message: `${el.typeName} argument ${p}` });
    if (problems.length) continue;
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors.push({ line, message: `${el.typeName} argument \`${issuePath(issue.path)}\`: ${issue.message}` });
      continue;
    }
    const problem = c.check?.(parsed.data, { baseDir: opts.baseDir, files: imageFiles });
    if (problem) errors.push({ line, message: `${el.typeName}: ${problem}` });
  }
  if (errors.length) return { ok: false, errors: dedupe(errors) };

  try {
    renderDoc(expanded.src, TRIAL_WIDTH, { baseDir: opts.baseDir, files: imageFiles });
  } catch (e) {
    const why = (e instanceof Error ? e.message : String(e)).replaceAll("\n", "; ");
    return { ok: false, errors: [{ line: at("root"), message: `the program is valid but pairtty could not draw it: ${why}` }] };
  }

  const idle = [...r.queryStatements.map((q) => [q.statementId, "Query"]), ...r.mutationStatements.map((m) => [m.statementId, "Mutation"])] as [
    string,
    string,
  ][];
  const warnings = dedupe([
    ...r.meta.orphaned.filter((o) => o !== "title").map((o) => ({ line: at(o), message: `\`${o}\` is defined but not reachable from root` })),
    ...elements(tree.root)
      .filter(({ el }) => ANSWERED.has(el.typeName) && !el.statementId)
      .map(({ el, owner }) => ({
        line: at(owner),
        message: `this \`${el.typeName}\` is not a statement of its own, so the user cannot answer it; write \`name = ${el.typeName}(...)\` and use \`name\` directly, not inside @Each or a ternary`,
      })),
    ...idle.map(([id, kind]) => ({ line: at(id), message: `\`${id}\` is a ${kind}, and pairtty calls no tools, so it keeps the value it starts with` })),
  ]);
  const statements = elements(tree.root).flatMap(({ el }) => (el.statementId ? [el.statementId] : []));
  return {
    ok: true,
    source: expanded.src,
    title: titleOf(src),
    statements: [...new Set(statements)],
    warnings,
  };
}

function dedupe(errors: LangError[]): LangError[] {
  const seen = new Set<string>();
  return errors
    .filter((e) => !seen.has(`${e.line}:${e.message}`) && seen.add(`${e.line}:${e.message}`))
    .sort((a, b) => a.line - b.line)
    .slice(0, 12);
}
