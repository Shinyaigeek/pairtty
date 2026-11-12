import { inline, wrapSpans } from "./inline.ts";
import { padLine, span, type Line } from "./span.ts";
import { strWidth, truncate } from "./width.ts";

const B = { fg: "border" };

/** Shrink natural column widths until they fit `avail`, always taking from the widest column. */
export function fitColumns(natural: number[], avail: number, floor = 3): number[] {
  const w = [...natural];
  let total = w.reduce((a, b) => a + b, 0);
  while (total > avail) {
    let i = 0;
    for (let j = 1; j < w.length; j++) if (w[j]! > w[i]!) i = j;
    if (w[i]! <= floor) break;
    w[i]!--;
    total--;
  }
  return w;
}

export function kvLines(pairs: [string, string][], width: number): Line[] {
  const keyW = Math.min(Math.max(...pairs.map(([k]) => strWidth(k)), 1), Math.max(4, Math.floor(width / 3)));
  const valW = width - keyW - 2;
  const lines: Line[] = [];
  for (const [k, v] of pairs) {
    if (valW < 6) {
      lines.push(...wrapSpans([span(k, { fg: "muted", bold: true })], width));
      lines.push(...wrapSpans(inline(v), width - 2).map((l) => [span("  "), ...l]));
      continue;
    }
    wrapSpans(inline(v), valW).forEach((l, i) => {
      const key = i === 0 ? truncate(k, keyW) : "";
      lines.push([span(key, { fg: "muted", bold: true }), span(" ".repeat(keyW - strWidth(key) + 2)), ...l]);
    });
  }
  return lines;
}

/** Bordered table whose columns shrink and cells wrap; very narrow panes get one record per row. */
export function drawTable(props: { columns: string[]; rows: string[][]; title?: string }, width: number): Line[] {
  const { columns, rows, title } = props;
  const n = columns.length;
  const cells = (r: string[]) => columns.map((_, i) => r[i] ?? "");
  const avail = width - (n + 1) - 2 * n;
  const caption = title ? wrapSpans(inline(title, { bold: true }), width) : [];
  const natural = columns.map((c, i) => Math.max(strWidth(c), ...rows.map((r) => strWidth(cells(r)[i]!.replace(/\*\*|`/g, ""))), 1));
  const widths = fitColumns(natural, avail);
  if (avail < n * 3 || widths.some((w, i) => w < Math.min(natural[i]!, 8))) {
    const recs = rows.map((r) =>
      kvLines(
        columns.map((c, i) => [c, cells(r)[i]!]),
        width,
      ),
    );
    return [...caption, ...recs.flatMap((l, i) => (i ? [[span("─".repeat(width), B)], ...l] : l))];
  }
  const rule = (l: string, m: string, r: string): Line => [span(l + widths.map((w) => "─".repeat(w + 2)).join(m) + r, B)];
  const row = (texts: string[], style = {}): Line[] => {
    const wrapped = texts.map((tx, i) => wrapSpans(inline(tx, style), widths[i]!));
    const h = Math.max(1, ...wrapped.map((w) => w.length));
    const out: Line[] = [];
    for (let k = 0; k < h; k++) {
      const line: Line = [span("│", B)];
      wrapped.forEach((w, i) => line.push(span(" "), ...padLine(w[k] ?? [], widths[i]!), span(" "), span("│", B)));
      out.push(line);
    }
    return out;
  };
  return [...caption, rule("┌", "┬", "┐"), ...row(columns, { bold: true }), rule("├", "┼", "┤"), ...rows.flatMap((r) => row(cells(r))), rule("└", "┴", "┘")];
}

type TreeNode = { label: string; kids: TreeNode[] };

export function parseTree(text: string): TreeNode[] {
  const roots: TreeNode[] = [];
  const stack: { depth: number; node: TreeNode }[] = [];
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    const depth = raw.length - raw.trimStart().length;
    const node = { label: raw.trim(), kids: [] };
    while (stack.length && stack[stack.length - 1]!.depth >= depth) stack.pop();
    (stack.length ? stack[stack.length - 1]!.node.kids : roots).push(node);
    stack.push({ depth, node });
  }
  return roots;
}

/** Tree with ├── └── guides from an indented outline. */
export function drawTree(text: string, width: number): Line[] {
  const lines: Line[] = [];
  const walk = (nodes: TreeNode[], prefix: string, top: boolean) =>
    nodes.forEach((n, i) => {
      const last = i === nodes.length - 1;
      const guide = top ? "" : last ? "└── " : "├── ";
      const cont = top ? "" : last ? "    " : "│   ";
      const pre = strWidth(prefix + guide) < width - 4 ? prefix + guide : "";
      const contPre = pre ? prefix + cont : "";
      const style = n.kids.length ? { bold: true, fg: "accent" } : {};
      lines.push(...wrapSpans([span(pre, B), ...inline(n.label, style)], width, [span(contPre + (n.kids.length ? "│ " : "  "), B)]));
      walk(n.kids, contPre, false);
    });
  walk(parseTree(text), "", true);
  return lines;
}
