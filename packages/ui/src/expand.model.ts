export type Arg = { name: string; type: string; description?: string; optional: boolean };

export type Define = { name: string; description: string; args: Arg[]; body: string; example: string };

export type ExpandError = { line: number; message: string };

const IDENT_START = /[A-Za-z_$]/;
const IDENT = /[\w$]/;

function skipString(src: string, i: number): number {
  const q = src[i];
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === "\\") j++;
    else if (src[j] === q) return j + 1;
  }
  return src.length;
}

const isComment = (src: string, i: number) => src[i] === "#" || (src[i] === "/" && src[i + 1] === "/");
const skipComment = (src: string, i: number) => {
  const nl = src.indexOf("\n", i);
  return nl < 0 ? src.length : nl;
};

function callArgs(src: string, open: number): { args: string[]; end: number } {
  const args: string[] = [];
  let depth = 0;
  let from = open + 1;
  let i = open + 1;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '"' || c === "'") {
      i = skipString(src, i);
      continue;
    }
    if (isComment(src, i)) {
      i = skipComment(src, i);
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) {
        args.push(src.slice(from, i).trim());
        if (args.length === 1 && args[0] === "") args.pop();
        else if (args.length > 1 && args.at(-1) === "") args.pop();
        return { args, end: i + 1 };
      }
      depth--;
    } else if (c === "," && depth === 0) {
      args.push(src.slice(from, i).trim());
      from = i + 1;
    }
    i++;
  }
  return { args, end: src.length };
}

function substitute(body: string, values: Map<string, string>): string {
  let out = "";
  let i = 0;
  while (i < body.length) {
    const c = body[i]!;
    if (c === '"' || c === "'") {
      const end = skipString(body, i);
      out += body.slice(i, end);
      i = end;
    } else if (IDENT_START.test(c) && !IDENT.test(body[i - 1] ?? "")) {
      const word = /^[A-Za-z_$][\w$]*/.exec(body.slice(i))![0];
      out += values.get(word) ?? word;
      i += word.length;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function expandIn(src: string, defines: ReadonlyMap<string, Define>, stack: string[], errors: ExpandError[], line?: number): string {
  let out = "";
  let at = 1;
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '"' || c === "'" || isComment(src, i)) {
      const end = c === '"' || c === "'" ? skipString(src, i) : skipComment(src, i);
      const chunk = src.slice(i, end);
      at += chunk.split("\n").length - 1;
      out += chunk;
      i = end;
      continue;
    }
    if (c === "\n") at++;
    if (!IDENT_START.test(c) || IDENT.test(src[i - 1] ?? "")) {
      out += c;
      i++;
      continue;
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))![0];
    const paren = /^[ \t]*\(/.exec(src.slice(i + word.length));
    const def = defines.get(word);
    if (!def || !paren) {
      out += word;
      i += word.length;
      continue;
    }
    const where = line ?? at;
    const { args, end } = callArgs(src, i + word.length + paren[0].length - 1);
    const raw = src.slice(i, end);
    at += raw.split("\n").length - 1;
    i = end;
    if (stack.includes(word)) {
      errors.push({ line: where, message: `\`${word}\` calls itself (${[...stack.slice(stack.indexOf(word)), word].join(" -> ")})` });
      out += raw;
      continue;
    }
    if (args.length > def.args.length) {
      errors.push({ line: where, message: `${word} takes ${def.args.length} arg(s), got ${args.length}` });
      out += raw;
      continue;
    }
    const missing = def.args.find((a, k) => !a.optional && k >= args.length);
    if (missing) {
      errors.push({ line: where, message: `${word}: missing required argument \`${missing.name}\`` });
      out += raw;
      continue;
    }
    const values = new Map(def.args.map((a, k) => [a.name, k < args.length ? expandIn(args[k]!, defines, stack, errors, where) : "null"]));
    out += expandIn(substitute(def.body, values), defines, [...stack, word], errors, where);
  }
  return out;
}

export function expand(src: string, defines: ReadonlyMap<string, Define>): { ok: true; src: string } | { ok: false; errors: ExpandError[] } {
  if (!defines.size) return { ok: true, src };
  const errors: ExpandError[] = [];
  const out = expandIn(src, defines, [], errors);
  return errors.length ? { ok: false, errors } : { ok: true, src: out };
}

function arrivingFrom(src: string): number {
  let depth = 0;
  let from = 0;
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '"' || c === "'") {
      i = skipString(src, i);
      continue;
    }
    if (isComment(src, i)) {
      i = skipComment(src, i);
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
    else if (c === "\n" && depth === 0) from = i + 1;
    i++;
  }
  return from;
}

// A call is expanded as text, so one cut off inside an argument would expand into a body that closes around half a value. The statement still arriving is left out while it calls a custom component.
export function expandArrived(src: string, defines: ReadonlyMap<string, Define>): string {
  if (!defines.size) return src;
  const from = arrivingFrom(src);
  const arriving = src.slice(from);
  const errors: ExpandError[] = [];
  const untouched = expandIn(arriving, defines, [], errors) === arriving && !errors.length;
  return expandIn(src.slice(0, from), defines, [], []) + (untouched ? arriving : "");
}

export function expandBody(def: Define, defines: ReadonlyMap<string, Define>): ExpandError[] {
  const errors: ExpandError[] = [];
  expandIn(def.body, defines, [def.name], errors, 1);
  return errors;
}
