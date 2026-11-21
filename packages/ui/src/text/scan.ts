/** `pairtty` is the markup every text argument takes; `markdown` is what `Markdown` reads. */
export type Dialect = "pairtty" | "markdown";

/** One piece of an inline scan. `raw` text is already pairtty markup and is emitted verbatim; an unmatched mark is literal text. */
export type Piece =
  | { kind: "text"; text: string; raw: boolean }
  | { kind: "code"; text: string }
  | { kind: "mark"; style: "bold" | "em"; open: boolean; text: string; matched: boolean };

type Mark = Extract<Piece, { kind: "mark" }>;
type Kind = {
  chars: string;
  style: Mark["style"];
  dialects: Dialect[];
  opens(prev: string, next: string): boolean;
  closes(prev: string, next: string): boolean;
};

const space = (c: string) => c !== "" && /\s/u.test(c);
const word = (c: string) => c !== "" && /[\p{L}\p{N}]/u.test(c);
const punct = (c: string) => c !== "" && /[!-/:-@[-`{-~]/.test(c);
const BOTH: Dialect[] = ["pairtty", "markdown"];
const MD: Dialect[] = ["markdown"];
const KINDS: Kind[] = [
  { chars: "***", style: "bold", dialects: MD, opens: (_, next) => !space(next), closes: (prev) => !space(prev) },
  { chars: "___", style: "bold", dialects: MD, opens: (_, next) => !space(next), closes: (prev) => !space(prev) },
  { chars: "**", style: "bold", dialects: BOTH, opens: () => true, closes: () => true },
  {
    chars: "__",
    style: "bold",
    dialects: MD,
    opens: (prev, next) => !word(prev) && prev !== "_" && !space(next),
    closes: (prev, next) => !space(prev) && !word(next) && next !== "_",
  },
  {
    chars: "*",
    style: "em",
    dialects: MD,
    opens: (prev, next) => !word(prev) && prev !== "*" && !space(next) && next !== "*",
    closes: (prev, next) => !space(prev) && !word(next) && next !== "*",
  },
  { chars: "_", style: "em", dialects: BOTH, opens: (prev) => !word(prev), closes: (_, next) => !word(next) },
];
const ESCAPABLE = "*_`\\";
const SCHEMES = ["<https://", "<http://"];
const escapeUrl = (url: string) => url.replace(/[\\`*_]/g, "\\$&");

/** A look-ahead from `s` to a terminator. A later walk that starts inside the last one reuses its end, which keeps the scan linear. */
const memo = (walk: (s: number) => number) => {
  let start = 1;
  let end = 0;
  return (s: number) => {
    if (s < start || s > end) {
      start = s;
      end = walk(s);
    }
    return end;
  };
};

/** Read inline markup left to right in one pass. Emphasis is a stack; a closer closes the nearest open entry of its kind and drops the entries above it. */
export function scan(text: string, dialect: Dialect): Piece[] {
  const len = text.length;
  const md = dialect === "markdown";
  const kinds = KINDS.filter((k) => k.dialects.includes(dialect));
  const at = (i: number) => (i < 0 || i >= len ? "" : String.fromCodePoint(text.codePointAt(i)!));
  const before = (i: number) => {
    const c = text.charCodeAt(i - 1);
    return c >= 0xdc00 && c <= 0xdfff ? at(i - 2) : at(i - 1);
  };
  const isPair = (i: number) => text[i] === "\\" && (md ? punct(text[i + 1] ?? "") : i + 1 < len && text[i + 1] !== "\n");

  let noBacktickFrom = len;
  const codeEnd = (i: number) => {
    if (i + 1 >= noBacktickFrom) return -1;
    const e = text.indexOf("`", i + 1);
    if (e < 0) noBacktickFrom = i + 1;
    return e === i + 1 ? -1 : e;
  };
  const labelEnd = memo((s) => {
    for (let i = s; i < len;) {
      if (text[i] === "]") return i;
      const e = text[i] === "`" ? codeEnd(i) : -1;
      i = e > 0 ? e + 1 : isPair(i) ? i + 2 : i + 1;
    }
    return len;
  });
  const urlEnd = memo((s) => {
    for (let i = s; i < len; i++) {
      if (isPair(i)) i++;
      else if (text[i] === ")" || space(text[i]!)) return i;
    }
    return len;
  });
  let titleFrom = -1;
  let titleTo = 0;
  const titleEnd = (s: number) => {
    if (s === titleFrom) return titleTo;
    let i = s;
    while (i < len && space(text[i]!)) i++;
    const q = text[i] === '"' ? text.indexOf('"', i + 1) : -1;
    titleFrom = s;
    return (titleTo = q < 0 ? len : q + 1);
  };
  const autoEnd = memo((s) => {
    let i = s;
    while (i < len && text[i] !== ">" && !space(text[i]!)) i++;
    return i;
  });
  // Pairtty bodies are flat, so an opener opens only when its closer is on the same line; the walk stops at a closer, a newline or the end.
  const closerAfter = kinds.map((k) =>
    memo((s) => {
      for (let i = s; i < len; i++) {
        if (isPair(i)) i++;
        else if (text[i] === "\n" || (i > s && text.startsWith(k.chars, i) && k.closes(before(i), at(i + k.chars.length)))) return i;
      }
      return len;
    }),
  );
  const rawUrl = (s: number, e: number) => {
    let url = "";
    for (let i = s; i < e; i++) url += text[isPair(i) && i + 1 < e ? ++i : i];
    return escapeUrl(url);
  };

  const out: Piece[] = [];
  const stack: { kind: Kind; mark: Mark; end: number }[] = [];
  const open = kinds.map(() => 0);
  const unwind = (depth: number) => {
    for (const entry of stack.splice(depth)) open[kinds.indexOf(entry.kind)]!--;
  };
  let label: { close: number; tail: Piece[]; end: number } | null = null;
  // An escape pair or a code span counts as punctuation for the emphasis rules, whatever it holds.
  let prevAt = -1;
  let prevChar = "";
  let plain = "";
  const piece = (text: string, raw: boolean): Piece => ({ kind: "text", text, raw });
  const flush = () => {
    if (plain) out.push(piece(plain, false));
    plain = "";
  };
  const emit = (...pieces: Piece[]) => {
    flush();
    out.push(...pieces);
  };

  const emphasis = (p: number, c: string): number => {
    let r = 1;
    while (r < 3 && text[p + r] === c) r++;
    const prev = p === prevAt ? prevChar : before(p);
    const fits = kinds.filter((k) => k.chars[0] === c && k.chars.length <= r);
    const closers = fits.filter((k) => k.closes(prev, at(p + k.chars.length)) && open[kinds.indexOf(k)]! > 0);
    for (let i = stack.length - 1; closers.length && i >= 0 && (md || i === stack.length - 1); i--) {
      const entry = stack[i]!;
      if (!closers.includes(entry.kind) || p <= entry.end) continue;
      unwind(i);
      entry.mark.matched = true;
      emit({ kind: "mark", style: entry.kind.style, open: false, text: entry.kind.chars, matched: true });
      return p + entry.kind.chars.length;
    }
    if (!md && stack.length) return p;
    const opener = fits.find((k) => k.opens(prev, at(p + k.chars.length)));
    if (!opener) return p;
    const end = p + opener.chars.length;
    if (!md) {
      const q = closerAfter[kinds.indexOf(opener)]!(end);
      if (q >= len || text[q] === "\n") return p;
    }
    const mark: Mark = { kind: "mark", style: opener.style, open: true, text: opener.chars, matched: false };
    emit(mark);
    stack.push({ kind: opener, mark, end });
    open[kinds.indexOf(opener)]!++;
    return end;
  };

  const link = (q: number) => {
    const close = labelEnd(q + 1);
    if (close >= len || text[close + 1] !== "(") return null;
    const from = close + 2;
    const to = urlEnd(from);
    const end = text[to] === ")" ? to : titleEnd(to);
    return text[end] === ")" ? { close, from, to, end: end + 1 } : null;
  };

  let p = 0;
  while (p < len) {
    const c = text[p]!;
    if (c === "\n") unwind(0);
    if (label && p === label.close) {
      emit(...label.tail);
      p = label.end;
      label = null;
      continue;
    }
    if (c === "\\" && isPair(p)) {
      const next = at(p + 1);
      if (md && ESCAPABLE.includes(next)) emit(piece(`\\${next}`, true));
      else plain += md || ESCAPABLE.includes(next) ? next : `\\${next}`;
      p += 1 + next.length;
      prevAt = p;
      prevChar = "\\";
      continue;
    }
    if (c === "`" && (md || !stack.length)) {
      const e = codeEnd(p);
      if (e > 0) {
        emit({ kind: "code", text: text.slice(p + 1, e) });
        p = e + 1;
        prevAt = p;
        prevChar = "`";
        continue;
      }
    }
    if (c === "*" || c === "_") {
      const q = emphasis(p, c);
      if (q > p) {
        p = q;
        continue;
      }
    }
    if (md && !label && (c === "[" || (c === "!" && text[p + 1] === "["))) {
      const q = c === "!" ? p + 1 : p;
      const l = link(q);
      if (l && c !== "!" && text.slice(q + 1, l.close) === text.slice(l.from, l.to)) {
        emit(piece(rawUrl(l.from, l.to), true));
        p = l.end;
        continue;
      }
      if (l) {
        label = { close: l.close, end: l.end, tail: c === "!" ? [] : [piece(" (", false), piece(rawUrl(l.from, l.to), true), piece(")", false)] };
        p = q + 1;
        continue;
      }
    }
    const scheme = md && c === "<" ? SCHEMES.find((s) => text.startsWith(s, p)) : undefined;
    if (scheme) {
      const s = p + scheme.length;
      const e = autoEnd(s);
      if (e > s && text[e] === ">" && (!label || e < label.close)) {
        emit(piece(escapeUrl(text.slice(p + 1, e)), true));
        p = e + 1;
        continue;
      }
    }
    plain += c;
    p++;
  }
  flush();
  return out;
}
