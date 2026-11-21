/** `number` is set on an ordered item and is the number to draw. */
export type ListItem = { depth: number; text: string; number?: number };

/** Every string except `code.text` already holds pairtty inline markup. */
export type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: ListItem[] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "quote"; text: string }
  | { kind: "rule" }
  | { kind: "table"; columns: string[]; rows: string[][] };

const FENCE = /^( *)(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6}) +(.*)$/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const SETEXT = /^ *={3,} *$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const ITEM = /^( *)([-*+]|\d+[.)]) +(.*)$/;

const indentOf = (line: string) => line.length - line.trimStart().length;
const isDelimiter = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .every((c) => /^\s*:?-+:?\s*$/.test(c));
const isTable = (lines: string[], i: number) => lines[i]!.includes("|") && (lines[i + 1] ?? "").includes("|") && isDelimiter(lines[i + 1]!);
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => inlineMarkdown(c.trim().replaceAll("\\|", "|")));
// A numbered item interrupts a paragraph only from 1, so "in\n2024. The year" stays prose.
const interrupts = (line: string) => {
  const item = ITEM.exec(line);
  return item ? !/\d/.test(item[2]!) || parseInt(item[2]!) === 1 : [FENCE, HEADING, RULE, SETEXT, QUOTE].some((re) => re.test(line));
};
const startsBlock = (lines: string[], i: number) => interrupts(lines[i]!) || isTable(lines, i);

const breaks = (line: string) => line.endsWith("  ") || /(?<!\\)\\$/.test(line);
/** Join source lines with a space, or with "\n" after a line ending in a backslash or two spaces. */
const joinLines = (raw: string[]) =>
  raw
    .map((l, k) => (k < raw.length - 1 && breaks(l) ? `${(l.endsWith("  ") ? l : l.slice(0, -1)).trim()}\n` : `${l.trim()} `))
    .join("")
    .trim();

function sourceLines(src: string): string[] {
  const lines = src.split(/\r?\n/).map((l) => l.replace(/^[ \t]+/, (ws) => ws.replaceAll("\t", "    ")));
  while (lines.length && !lines[0]!.trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
  const cut = Math.min(...lines.filter((l) => l.trim()).map(indentOf));
  return lines.map((l) => l.slice(cut));
}

export function parseMarkdown(src: string): Block[] {
  const lines = sourceLines(src);
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[2]!;
      const close = new RegExp(`^ *${mark[0]}{${mark.length},} *$`);
      const indent = new RegExp(`^ {0,${fence[1]!.length}}`);
      const body: string[] = [];
      for (i++; i < lines.length && !close.test(lines[i]!); i++) body.push(lines[i]!.replace(indent, ""));
      i++;
      blocks.push({ kind: "code", lang: fence[3]!.trim().split(/\s+/)[0]!, text: body.join("\n") });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const text = heading[2]!
        .trimEnd()
        .replace(/(?<= )#+$/, "")
        .trimEnd();
      blocks.push({ kind: "heading", level: heading[1]!.length, text: inlineMarkdown(text) });
      i++;
      continue;
    }

    if (isTable(lines, i)) {
      const columns = cells(line);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i]!.trim() && lines[i]!.includes("|"); i++) rows.push(cells(lines[i]!).slice(0, columns.length));
      blocks.push({ kind: "table", columns, rows });
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ kind: "rule" });
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const paras: string[][] = [[]];
      for (let q; i < lines.length && (q = QUOTE.exec(lines[i]!)); i++) {
        if (q[1]!.trim()) paras[paras.length - 1]!.push(q[1]!);
        else if (paras[paras.length - 1]!.length) paras.push([]);
      }
      const text = paras
        .filter((p) => p.length)
        .map(joinLines)
        .join("\n\n");
      blocks.push({ kind: "quote", text: inlineMarkdown(text) });
      continue;
    }

    const first = ITEM.exec(line);
    if (first) {
      const ordered = /\d/.test(first[2]!);
      const items: { depth: number; number?: number; lines: string[] }[] = [];
      const stack = [first[1]!.length];
      const numbers: (number | undefined)[] = [];
      while (i < lines.length) {
        const cur = lines[i]!;
        if (!cur.trim()) {
          const next = lines[i + 1] ?? "";
          if (next.trim() && (ITEM.test(next) || indentOf(next) >= 2)) {
            i++;
            continue;
          }
          break;
        }
        if (RULE.test(cur) || FENCE.test(cur)) break;
        const item = ITEM.exec(cur);
        if (item) {
          const indent = item[1]!.length;
          while (stack.length > 1 && indent < stack[stack.length - 1]!) stack.pop();
          if (indent > stack[stack.length - 1]!) stack.push(indent);
          const depth = stack.length - 1;
          if (depth === 0 && /\d/.test(item[2]!) !== ordered) break;
          numbers.length = depth + 1;
          const prev = numbers[depth];
          numbers[depth] = /\d/.test(item[2]!) ? (prev === undefined ? parseInt(item[2]!) : prev + 1) : undefined;
          items.push({ depth, number: numbers[depth], lines: [item[3]!] });
        } else if (indentOf(cur) >= 2) items[items.length - 1]!.lines.push(cur);
        else break;
        i++;
      }
      blocks.push({
        kind: "list",
        items: items.map(({ depth, number, lines }) => ({ depth, text: inlineMarkdown(joinLines(lines)), ...(number === undefined ? {} : { number }) })),
      });
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && (para.length === 0 || !startsBlock(lines, i))) para.push(lines[i++]!);
    const under = lines[i] ?? "";
    if (SETEXT.test(under) || RULE.exec(under)?.[1] === "-") {
      blocks.push({ kind: "heading", level: SETEXT.test(under) ? 1 : 2, text: inlineMarkdown(joinLines(para)) });
      i++;
      continue;
    }
    blocks.push({ kind: "paragraph", text: inlineMarkdown(joinLines(para)) });
  }
  return blocks;
}

const PARK = 0xf0000;
const PARKED = /[\u{F0000}-\u{10FFFD}]/gu;
const LITERAL = /\\([!-/:-@[-`{-~])|`[^`]*`|[\u{F0000}-\u{10FFFD}]/gu;

/** Markdown inline syntax to pairtty's: **bold**, `code`, _em_, and links as `text (url)`. A backslash-escaped punctuation character is drawn bare, and a code span passes through untouched. */
export function inlineMarkdown(text: string): string {
  const literals: string[] = [];
  const park = (literal: string) => String.fromCodePoint(PARK + literals.push(literal) - 1);
  // A URL is parked with pairtty escapes so no emphasis rule reads the underscores in `src/__init__.py`.
  const url = (href: string) => park(href.replace(/[\\`*_]/g, "\\$&"));
  return (
    text
      .replace(LITERAL, (m, escaped: string | undefined) => park(escaped === undefined ? m : "*_`\\".includes(escaped) ? `\\${escaped}` : escaped))
      .replace(/!\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, "$1")
      .replace(/\[([^\]]*)\]\(([^)\s]*)(?:\s+"[^"]*")?\)/g, (_, label: string, href: string) => (label === href ? url(href) : `${label} (${url(href)})`))
      .replace(/<(https?:\/\/[^>\s]+)>/g, (_, href: string) => url(href))
      .replace(/(\*\*\*|___)(?!\s)(.+?)(?<!\s)\1/g, "**$2**")
      .replace(/(?<![\p{L}\p{N}_])__(?!\s)(.+?)(?<!\s)__(?![\p{L}\p{N}_])/gu, "**$1**")
      .replace(/(?<![\p{L}\p{N}*])\*(?![\s*])((?:\*\*.+?\*\*|[^*])+?)(?<!\s)\*(?![\p{L}\p{N}*])/gu, (_, inner: string) => `_${inner.replaceAll("**", "")}_`)
      // Nested emphasis keeps the outer style: pairtty cannot draw bold italic.
      .replace(/\*\*(.+?)\*\*/g, (_, inner: string) => `**${inner.replace(/(?<![\p{L}\p{N}])_(.+?)_(?![\p{L}\p{N}])/gu, "$1")}**`)
      .replace(PARKED, (c) => literals[c.codePointAt(0)! - PARK]!)
  );
}
