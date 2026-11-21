import { createParser, type ElementNode, type ParseResult } from "@openuidev/lang-core";
import type { z } from "zod";
import type { Components } from "./config.ts";
import { expand } from "./expand.ts";
import { library, registry } from "./registry.tsx";

/** A problem in an OpenUI Lang program, located by the line of the statement it belongs to. */
export type LangError = { line: number; message: string };

/** On success `source` is the program with custom components expanded, which is what the viewer renders. */
export type Checked = { ok: true; source: string; title?: string; statements: string[]; warnings: LangError[] } | { ok: false; errors: LangError[] };

let parser: ReturnType<typeof createParser> | undefined;
const parse = (src: string): ParseResult => (parser ??= createParser(library.toJSONSchema(), "Stack")).parse(src);

type Scan = {
  /** Statement name -> line it starts on. */
  statements: Map<string, number>;
  /** Every `name =` in order, a repeated name included. */
  defs: { name: string; line: number }[];
  /** Identifier -> first line it is used on outside its own `name =`. */
  uses: Map<string, number>;
  /** Called name -> first line it is called on. */
  calls: Map<string, number>;
  /** Line of an argument written as `name: value`, which OpenUI Lang does not have. */
  namedArg?: number;
  /** Line of a `"""` string. */
  tripleQuote?: number;
  /** Line where a bracket or string opened and never closed. */
  unclosed?: number;
};

/** lang-core's tokens carry no offsets, so locate statements, references and common mistakes by rescanning. */
export function scan(src: string): Scan {
  const out: Scan = { statements: new Map(), defs: [], uses: new Map(), calls: new Map() };
  const opens: number[] = [];
  let line = 1;
  let quote = "";
  let quoteLine = 0;
  let lineStart = true;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      if (src[i] === "\n") line++;
      continue;
    }
    if (c === "\n") {
      line++;
      lineStart = true;
      continue;
    }
    if (lineStart && opens.length === 0) {
      const end = src.indexOf("\n", i);
      const m = /^[ \t]*([A-Za-z_$][\w$]*)[ \t]*=(?!=)/.exec(src.slice(i, end < 0 ? undefined : end));
      if (m) {
        if (!out.statements.has(m[1]!)) out.statements.set(m[1]!, line);
        out.defs.push({ name: m[1]!, line });
        i += m[0].length - 1;
        lineStart = false;
        continue;
      }
    }
    lineStart = false;
    if (c === '"' || c === "'") {
      if (src.startsWith('"""', i)) out.tripleQuote ??= line;
      quote = c;
      quoteLine = line;
    } else if (c === "(" || c === "[" || c === "{") opens.push(line);
    else if (c === ")" || c === "]" || c === "}") opens.pop();
    else if (c === "#" || (c === "/" && src[i + 1] === "/")) while (i + 1 < src.length && src[i + 1] !== "\n") i++;
    else if (/[A-Za-z_$]/.test(c) && !/[\w$]/.test(src[i - 1] ?? "")) {
      const word = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))![0];
      const after = src.slice(i + word.length).match(/^[ \t]*(.)/)?.[1];
      if (after === ":" && opens.length) out.namedArg ??= line;
      else if (after === "(") {
        if (!out.calls.has(word)) out.calls.set(word, line);
      } else if (!out.uses.has(word)) out.uses.set(word, line);
      i += word.length - 1;
    }
  }
  if (quote) out.unclosed = quoteLine;
  else if (opens.length) out.unclosed = opens[0];
  return out;
}

/**
 * A statement's source as written, from its `name =` line up to the next statement, including the
 * continuation lines of a multi-line string. A repeated name gives its last definition, the one lang-core draws.
 */
export function statementSource(src: string, id: string): string | undefined {
  const defs = scan(src).defs;
  const i = defs.findLastIndex((d) => d.name === id);
  if (i < 0) return undefined;
  return src
    .split("\n")
    .slice(defs[i]!.line - 1, defs[i + 1] && defs[i + 1]!.line - 1)
    .join("\n")
    .trimEnd();
}

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1]!.toLowerCase() === b[j - 1]!.toLowerCase() ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** The closest name within a small edit distance, as a ` (did you mean X?)` suffix. */
export function didYouMean(name: string, candidates: Iterable<string>): string {
  let best = "";
  let bestD = Infinity;
  for (const c of candidates) {
    const d = distance(name, c);
    if (d < bestD) [best, bestD] = [c, d];
  }
  return best && bestD <= Math.max(2, Math.floor(name.length / 3)) ? ` (did you mean ${best}?)` : "";
}

const isElement = (v: unknown): v is ElementNode => typeof v === "object" && v !== null && (v as ElementNode).type === "element";

/** Elements directly inside a prop value (lists searched, elements not descended into). */
function direct(v: unknown, out: ElementNode[] = []): ElementNode[] {
  if (Array.isArray(v)) for (const x of v) direct(x, out);
  else if (isElement(v)) out.push(v);
  return out;
}

/** Every element of the tree with the statement it sits in, in document order. */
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

export const issuePath = (path: PropertyKey[]) => path.map((p, i) => (typeof p === "number" ? `[${p}]` : i ? `.${String(p)}` : String(p))).join("");

/**
 * Validate a program the way `show` and `render_ui` need: every lang-core error is fatal (it would
 * silently drop the element), then each element's props go through its zod schema, which also checks
 * the tuples and enums nested inside lists, then each component's own `check`.
 *
 * Custom components are expanded first. Lines always come from a scan of `src` as written, so an
 * argument that spans lines and appears twice in a body does not shift the lines after it.
 * Without `components`, every built-in is on and there are no custom components.
 */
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

  for (const { el, owner } of elements(r.root)) {
    const c = registry[el.typeName]!;
    const props = Object.fromEntries(Object.entries(el.props).filter(([, v]) => v != null));
    const parsed = (c.props as z.ZodType).safeParse(props);
    const line = at(owner);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors.push({ line, message: `${el.typeName} argument \`${issuePath(issue.path)}\`: ${issue.message}` });
      continue;
    }
    const problem = c.check?.(parsed.data, opts);
    if (problem) errors.push({ line, message: `${el.typeName}: ${problem}` });
  }
  if (errors.length) return { ok: false, errors: dedupe(errors) };

  const titleM = /^title[ \t]*=[ \t]*("(?:[^"\\\n]|\\.)*")[ \t]*$/m.exec(src);
  const warnings = r.meta.orphaned.filter((o) => o !== "title").map((o) => ({ line: at(o), message: `\`${o}\` is defined but not reachable from root` }));
  const statements = elements(r.root).flatMap(({ el }) => (el.statementId ? [el.statementId] : []));
  return {
    ok: true,
    source: expanded.src,
    title: titleM ? (JSON.parse(titleM[1]!) as string) : undefined,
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

export const formatErrors = (errors: LangError[]) => errors.map((e) => `${e.line}: ${e.message}`).join("\n");
