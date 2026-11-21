import { span, type Line, type Span } from "./span.ts";
import { charWidth, strWidth } from "./width.ts";

type Style = Omit<Span, "text">;

const unescape = (text: string) => text.replace(/\\([*_`\\])/g, "$1");

/** Parse inline markup: **bold**, `code`, _em_. A backslash before `*`, `_`, a backtick or a backslash is that character. Unclosed markers stay literal. */
export function inline(text: string, base: Style = {}): Span[] {
  const out: Span[] = [];
  const re = /\\([*_`\\])|\*\*((?:\\.|[^\\\n])+?)\*\*|`([^`]+)`|(?<![\p{L}\p{N}])_((?:\\.|[^\\\n])+?)_(?![\p{L}\p{N}])/gu;
  let plain = "";
  const flush = () => {
    if (plain) out.push(span(plain, base));
    plain = "";
  };
  let last = 0;
  for (const m of text.matchAll(re)) {
    plain += text.slice(last, m.index);
    last = m.index! + m[0].length;
    if (m[1] !== undefined) {
      plain += m[1];
      continue;
    }
    flush();
    if (m[2] !== undefined) out.push(span(unescape(m[2]), { ...base, bold: true }));
    else if (m[3] !== undefined) out.push(span(m[3], { ...base, fg: "code" }));
    else out.push(span(unescape(m[4]!), { ...base, italic: true }));
  }
  plain += text.slice(last);
  flush();
  return out;
}

type Token = { text: string; style: Style; space: boolean };

function tokenize(spans: Span[]): Token[] {
  const tokens: Token[] = [];
  for (const s of spans) {
    const { text, ...style } = s;
    let word = "";
    const flush = () => {
      if (word) tokens.push({ text: word, style, space: false });
      word = "";
    };
    for (const ch of text) {
      if (ch === " ") {
        flush();
        tokens.push({ text: " ", style, space: true });
      } else if (charWidth(ch) === 2) {
        flush();
        tokens.push({ text: ch, style, space: false });
      } else word += ch;
    }
    flush();
  }
  return tokens;
}

/** Greedy word wrap of styled spans into lines of at most `width` cells. CJK breaks between any chars. */
export function wrapSpans(spans: Span[], width: number, indent: Line = []): Line[] {
  if (width < 1) return [];
  const paragraphs: Span[][] = [[]];
  for (const s of spans) {
    const parts = s.text.split("\n");
    parts.forEach((p, i) => {
      if (i > 0) paragraphs.push([]);
      if (p) paragraphs[paragraphs.length - 1]!.push({ ...s, text: p });
    });
  }
  const lines: Line[] = [];
  const indentW = strWidth(indent.map((s) => s.text).join(""));
  for (const para of paragraphs) {
    let line: Line = [];
    let w = 0;
    let start = 0;
    let lead = true;
    const push = () => {
      while (line.length && line[line.length - 1]!.text === " ") line.pop();
      lines.push(line);
      line = [...indent];
      w = start = indentW;
    };
    for (const tok of tokenize(para)) {
      const tw = strWidth(tok.text);
      if (tok.space) {
        if ((lead || w > start) && w + 1 <= width) {
          line.push({ ...tok.style, text: " " });
          w += 1;
        }
        continue;
      }
      lead = false;
      if (w + tw > width && w > start) push();
      if (tw <= width - w) {
        line.push({ ...tok.style, text: tok.text });
        w += tw;
        continue;
      }
      let chunk = "";
      for (const ch of tok.text) {
        const cw = charWidth(ch);
        if (w + strWidth(chunk) + cw > width) {
          if (chunk) line.push({ ...tok.style, text: chunk });
          chunk = "";
          push();
        }
        chunk += ch;
      }
      if (chunk) {
        line.push({ ...tok.style, text: chunk });
        w += strWidth(chunk);
      }
    }
    push();
  }
  return lines.map(merge);
}

function merge(line: Line): Line {
  const out: Line = [];
  for (const s of line) {
    const prev = out[out.length - 1];
    if (prev && sameStyle(prev, s)) out[out.length - 1] = { ...prev, text: prev.text + s.text };
    else out.push(s);
  }
  return out;
}

function sameStyle(a: Span, b: Span): boolean {
  return a.fg === b.fg && a.bg === b.bg && !!a.bold === !!b.bold && !!a.dim === !!b.dim && !!a.italic === !!b.italic && !!a.underline === !!b.underline;
}
