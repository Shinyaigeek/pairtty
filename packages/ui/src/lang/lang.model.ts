export type LangError = { line: number; message: string };

export type Checked = { ok: true; source: string; title?: string; statements: string[]; warnings: LangError[] } | { ok: false; errors: LangError[] };

type Scan = {
  statements: Map<string, number>;
  defs: { name: string; line: number }[];
  uses: Map<string, number>;
  calls: Map<string, number>;
  namedArg?: number;
  tripleQuote?: number;
  unclosed?: number;
};

// lang-core's tokens carry no offsets, so statements, references and common mistakes are located by rescanning.
export function scan(src: string): Scan {
  const out: Scan = { statements: new Map(), defs: [], uses: new Map(), calls: new Map() };
  const opens: { line: number; bracket: string }[] = [];
  // The last character outside a string that is not white space: a named argument's key starts an argument, so it follows `(` or `,`.
  let before = "";
  let line = 1;
  let quote = "";
  let quoteLine = 0;
  let lineStart = true;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) {
        quote = "";
        before = c;
      }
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
    if (c === " " || c === "\t" || c === "\r") continue;
    if (c === '"' || c === "'") {
      if (src.startsWith('"""', i)) out.tripleQuote ??= line;
      quote = c;
      quoteLine = line;
    } else if (c === "(" || c === "[" || c === "{") opens.push({ line, bracket: c });
    else if (c === ")" || c === "]" || c === "}") opens.pop();
    else if (c === "#" || (c === "/" && src[i + 1] === "/")) {
      while (i + 1 < src.length && src[i + 1] !== "\n") i++;
      continue;
    } else if (/[A-Za-z_$]/.test(c) && !/[\w$]/.test(src[i - 1] ?? "")) {
      const word = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))![0];
      const after = src.slice(i + word.length).match(/^[ \t]*(.)/)?.[1];
      // `{ rows: [] }` is an object and `(ok ? yes : no)` a ternary. Only `Callout("x", kind: "warn")` is the mistake.
      if (after === ":" && opens.at(-1)?.bracket === "(" && (before === "(" || before === ",")) out.namedArg ??= line;
      else if (after === "(") {
        if (!out.calls.has(word)) out.calls.set(word, line);
      } else if (!out.uses.has(word)) out.uses.set(word, line);
      i += word.length - 1;
    }
    before = src[i]!;
  }
  if (quote) out.unclosed = quoteLine;
  else if (opens.length) out.unclosed = opens[0]!.line;
  return out;
}

// A repeated name gives its last definition, the one lang-core draws.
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

export function titleOf(src: string): string | undefined {
  const m = /^title[ \t]*=[ \t]*("(?:[^"\\\n]|\\.)*")[ \t]*$/m.exec(src);
  if (!m) return undefined;
  // The pattern admits escapes JSON does not have, such as \q or \', and a title is not worth refusing a program for.
  try {
    return JSON.parse(m[1]!) as string;
  } catch {
    return undefined;
  }
}

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1]!.toLowerCase() === b[j - 1]!.toLowerCase() ? 0 : 1));
  return d[a.length]![b.length]!;
}

export function didYouMean(name: string, candidates: Iterable<string>): string {
  let best = "";
  let bestD = Infinity;
  for (const c of candidates) {
    const d = distance(name, c);
    if (d < bestD) [best, bestD] = [c, d];
  }
  return best && bestD <= Math.max(2, Math.floor(name.length / 3)) ? ` (did you mean ${best}?)` : "";
}

export const issuePath = (path: PropertyKey[]) => path.map((p, i) => (typeof p === "number" ? `[${p}]` : i ? `.${String(p)}` : String(p))).join("");

export const formatErrors = (errors: LangError[]) => errors.map((e) => `${e.line}: ${e.message}`).join("\n");

export const MAX_EXPANDED = 1_000_000;

// lang-core inlines every statement where it is used and shares the node, so a program of a few lines can name a value far larger than itself. This sizes the tree as if each use were a copy, which is what evaluating it builds, and stops counting past the limit.
export function expandedSize(node: unknown, limit = MAX_EXPANDED): number {
  const sizes = new WeakMap<object, number>();
  const size = (v: unknown): number => {
    if (typeof v === "string") return v.length + 1;
    if (typeof v !== "object" || v === null) return 1;
    const known = sizes.get(v);
    if (known !== undefined) return known;
    sizes.set(v, 1);
    const n = v as { k?: string; name?: string; args?: unknown[] };
    let total = 1;
    if (n.k === "Comp" && n.name === "Each" && n.args) total += size(n.args[0]) * (1 + size(n.args[2]));
    else for (const x of Object.values(v)) if ((total += size(x)) > limit) break;
    total = Math.min(total, limit + 1);
    sizes.set(v, total);
    return total;
  };
  return size(node);
}
