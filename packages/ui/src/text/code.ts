import { span, type Line, type Span } from "./span.ts";
import { charWidth, truncate } from "./width.ts";

type Lang = { comment: string[]; keywords: Set<string> };
const words = (s: string) => new Set(s.split(" "));
const C_LIKE = "if else for while do return break continue switch case default try catch finally throw new delete typeof instanceof in of";
const LANGS: Record<string, Lang> = {
  ts: {
    comment: ["//"],
    keywords: words(
      `${C_LIKE} const let var function class extends implements interface type enum import export from as async await yield true false null undefined this super void never unknown any readonly public private protected static`,
    ),
  },
  py: {
    comment: ["#"],
    keywords: words(
      "def class return if elif else for while in not and or is import from as with try except finally raise pass break continue lambda yield async await True False None self global nonlocal match case",
    ),
  },
  go: {
    comment: ["//"],
    keywords: words(`${C_LIKE} func package import type struct interface map chan go defer select range var const nil true false fallthrough goto`),
  },
  rust: {
    comment: ["//"],
    keywords: words(
      "fn let mut const static struct enum impl trait pub use mod crate self Self super match if else for while loop in return break continue as where move ref async await dyn unsafe true false Some None Ok Err",
    ),
  },
  sh: { comment: ["#"], keywords: words("if then else elif fi for in do done while until case esac function return local export set unset echo exit") },
  sql: {
    comment: ["--"],
    keywords: words(
      "select from where join left right inner outer on group by order having limit insert into values update set delete create table index drop alter and or not null as distinct union SELECT FROM WHERE JOIN LEFT RIGHT INNER OUTER ON GROUP BY ORDER HAVING LIMIT INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE INDEX DROP ALTER AND OR NOT NULL AS DISTINCT UNION",
    ),
  },
  json: { comment: [], keywords: words("true false null") },
  plain: { comment: [], keywords: new Set() },
};
const ALIAS: Record<string, string> = {
  js: "ts",
  jsx: "ts",
  tsx: "ts",
  javascript: "ts",
  typescript: "ts",
  python: "py",
  golang: "go",
  rs: "rust",
  bash: "sh",
  zsh: "sh",
  shell: "sh",
  yaml: "sh",
  yml: "sh",
  toml: "sh",
  text: "plain",
  txt: "plain",
};

export function highlight(src: string, lang: string): Span[] {
  const l = LANGS[ALIAS[lang] ?? lang] ?? LANGS.plain!;
  const out: Span[] = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const c = l.comment.find((m) => rest.startsWith(m));
    if (c) {
      out.push(span(rest, { fg: "muted", italic: true }));
      break;
    }
    const str = /^(["'`])(?:\\.|(?!\1).)*\1?/.exec(rest);
    if (str) {
      out.push(span(str[0], { fg: "green" }));
      i += str[0].length;
      continue;
    }
    const num = /^\d[\d_.]*(?:e[+-]?\d+)?[a-z]*/i.exec(rest);
    if (num) {
      out.push(span(num[0], { fg: "magenta" }));
      i += num[0].length;
      continue;
    }
    const word = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(rest);
    if (word) {
      const kw = l.keywords.has(word[0]);
      const call = !kw && rest[word[0].length] === "(";
      out.push(span(word[0], kw ? { fg: "accent", bold: true } : call ? { fg: "blue" } : {}));
      i += word[0].length;
      continue;
    }
    const ch = String.fromCodePoint(rest.codePointAt(0)!);
    out.push(span(ch, /[{}()[\];,.:=<>+\-*/!&|?]/.test(ch) ? { fg: "muted" } : {}));
    i += ch.length;
  }
  return out;
}

/** Split styled spans into rows of exactly `width` cells (no word boundaries: code keeps its spacing). */
export function hardWrapSpans(spans: Span[], width: number): Line[] {
  const rows: Line[] = [[]];
  let w = 0;
  for (const s of spans) {
    let chunk = "";
    for (const ch of s.text.replace(/\t/g, "  ")) {
      const cw = charWidth(ch);
      if (w + cw > width) {
        if (chunk) rows[rows.length - 1]!.push({ ...s, text: chunk });
        rows.push([]);
        chunk = "";
        w = 0;
      }
      chunk += ch;
      w += cw;
    }
    if (chunk) rows[rows.length - 1]!.push({ ...s, text: chunk });
  }
  return rows;
}

function header(label: string, width: number): Line[] {
  return label ? [[span(truncate(label, width), { fg: "muted", italic: true })]] : [];
}

/** Source code with a line-number gutter; long lines wrap with a ┆ continuation mark. */
export function drawCode(props: { lang: string; text: string; title?: string; start?: number }, width: number): Line[] {
  const { lang, text, title } = props;
  const start = props.start ?? 1;
  const src = text.split("\n");
  const numW = String(start + src.length - 1).length;
  const codeW = width - numW - 4;
  const lines = header([title, lang].filter(Boolean).join(" · "), width);
  src.forEach((l, i) => {
    if (codeW < 8) {
      lines.push(...hardWrapSpans(highlight(l, lang), width));
      return;
    }
    hardWrapSpans(highlight(l, lang), codeW).forEach((row, k) => {
      const g = k === 0 ? String(start + i).padStart(numW) : " ".repeat(numW);
      lines.push([span(` ${g} `, { fg: "muted", dim: true }), span(k === 0 ? "│ " : "┆ ", { fg: "border" }), ...row]);
    });
  });
  return lines;
}

const DIFF_STYLE: [RegExp, Omit<Span, "text">][] = [
  [/^(\+\+\+|---|diff |index )/, { bold: true, fg: "muted" }],
  [/^@@/, { fg: "cyan" }],
  [/^\+/, { fg: "green" }],
  [/^-/, { fg: "red" }],
];

/** Unified diff: added lines green on a green tint, removed red, hunk headers cyan. Long lines wrap. */
export function drawDiff(props: { text: string; title?: string }, width: number): Line[] {
  const lines = header(props.title ?? "", width);
  for (const l of props.text.split("\n")) {
    const style = DIFF_STYLE.find(([re]) => re.test(l))?.[1] ?? {};
    const rows = hardWrapSpans([span(l, style)], width);
    lines.push(...rows.map((r) => (style.fg === "green" || style.fg === "red" ? r.map((s) => ({ ...s, bg: style.fg === "green" ? "addBg" : "delBg" })) : r)));
  }
  return lines;
}
