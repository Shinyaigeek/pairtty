import type { Anchor } from "@pairtty/ui/context";
import type { FieldState } from "@pairtty/ui/library";
import { registry } from "@pairtty/ui/registry";
import { renderDoc, type Layout } from "@pairtty/ui/render";
import { span, type Line } from "@pairtty/ui/text/span";
import { strWidth, truncate } from "@pairtty/ui/text/width";
import type { StatementId } from "@pairtty/store/types";
import { fieldWidth, layoutEditor, type Editor, type EditorLayout } from "./editor.ts";
import type { State } from "./state.ts";

export const GUTTER = 2;
// A space, then the 2-cell comment marker.
export const RAIL = 3;
// herdr reports one column more than it draws, so the last column is never trusted.
const RIGHT_MARGIN = 1;
export const contentWidth = (s: State) => Math.max(1, s.cols - GUTTER - RAIL - RIGHT_MARGIN);
export const viewHeight = (s: State) => Math.max(1, s.rows - 2);

export type Target = { kind: "comment"; id: StatementId } | { kind: "ask" } | { kind: "input"; id: StatementId };
export type FieldKey = string & { __brand: "FieldKey" };
export const fieldKey = (t: Target) => (t.kind === "ask" ? "ask" : `${t.kind}:${t.id}`) as FieldKey;
export type Draft = { target: Target; editor: Editor };

export type View = { layout: Layout; focusables: Anchor[] };

let memo: { key: unknown[]; view: View } | null = null;

export function view(s: State): View | null {
  if (!s.doc) return null;
  const typing = new Set(Object.values(s.drafts).flatMap((d) => (d.target.kind === "input" ? [d.target.id] : [])));
  // A string, so typing into a field that is already open keeps the memo.
  const key = [s.doc, contentWidth(s), s.local, s.images, [...typing].sort().join("\n")];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.view;
  const local = s.local;
  const layout = renderDoc(s.doc.source, contentWidth(s), {
    baseDir: s.doc.baseDir,
    images: s.images,
    local: (id) => local[id],
    typing: (id) => typing.has(id),
  });
  const seen = new Set<string>();
  const focusables: Anchor[] = [];
  for (const a of layout.anchors) {
    if (seen.has(a.id) || registry[a.kind]?.focusable === false) continue;
    seen.add(a.id);
    focusables.push(a);
  }
  const v = { layout, focusables: focusables.length > 1 ? focusables.filter((f) => f.id !== "root") : focusables };
  memo = { key, view: v };
  return v;
}

export type FieldHit = { row: number; left: number; right: number; what: "text" | "send" | "cancel" };

export type FieldBox = {
  key: FieldKey;
  target: Target;
  at: number;
  lines: Line[];
  layout: EditorLayout;
  multiline: boolean;
  active: boolean;
  hits: FieldHit[];
};

export const FIELD_TOP = 1;
export const FIELD_LEFT = 2;

const BUTTONS = [
  ["[Send]", "send"],
  ["[Cancel]", "cancel"],
] as const;

function drawBox(
  title: string,
  layout: EditorLayout,
  placeholder: string | undefined,
  empty: boolean,
  active: boolean,
  width: number,
): { lines: Line[]; hits: FieldHit[] } {
  const inner = Math.max(1, width - 4);
  const edge = active ? "accent" : "border";
  const label = title ? ` ${truncate(title, Math.max(0, width - 6))} ` : "";
  const top: Line = [
    span("╭─", { fg: edge }),
    span(label, { fg: active ? "accent" : "muted", bold: active }),
    span("─".repeat(Math.max(0, width - 3 - strWidth(label))) + "╮", { fg: edge }),
  ];
  const rows: Line[] = layout.rows.map((r, i) => {
    const show = empty && i === 0 && placeholder ? truncate(placeholder, inner) : r.text;
    const pad = " ".repeat(Math.max(0, inner - fieldWidth(show)));
    return [span("│ ", { fg: edge }), span(show, empty ? { fg: "muted", dim: true } : { fg: "fg" }), span(pad + " │", { fg: edge })];
  });
  const hits: FieldHit[] = rows.map((_, i) => ({ row: FIELD_TOP + i, left: 0, right: width, what: "text" }));
  const bottomRow = FIELD_TOP + rows.length;
  let buttons = BUTTONS.filter((_, i) => i === 0 || width >= 24);
  if (width < 10) buttons = [];
  const btnW = buttons.reduce((w, [t]) => w + strWidth(t) + 1, 0);
  const dash = Math.max(0, width - 2 - btnW - 1);
  const bottom: Line = [span("╰" + "─".repeat(dash), { fg: edge })];
  let x = 1 + dash;
  for (const [text, what] of buttons) {
    bottom.push(span(" "), span(text, { fg: active ? "accent" : "muted", bold: true }));
    hits.push({ row: bottomRow, left: x + 1, right: x + 1 + strWidth(text), what });
    x += 1 + strWidth(text);
  }
  bottom.push(span(" ".repeat(Math.max(0, width - 1 - x)) + "╯", { fg: edge }));
  return { lines: [top, ...rows, bottom], hits };
}

// Under the outermost enclosing block that is not a Stack, so a box never cuts through a Card's border or between the columns of a Row.
function insertionLine(v: View, id: StatementId): number {
  const a = v.layout.anchors.find((x) => x.id === id);
  if (!a || id === "root") return v.layout.lines.length;
  let end = a.end;
  for (const b of v.layout.anchors)
    if (b.id !== "root" && b.kind !== "Stack" && b.start <= a.start && b.end >= a.end && b.left <= a.left && b.right >= a.right) end = Math.max(end, b.end);
  return end;
}

const ORDER = { input: 0, comment: 1, ask: 2 } as const;

export function fields(s: State): FieldBox[] {
  const v = view(s);
  if (!v) return [];
  const width = contentWidth(s);
  const out: FieldBox[] = [];
  const add = (target: Target, title: string, multiline: boolean, placeholder?: string) => {
    const key = fieldKey(target);
    const editor = s.drafts[key]?.editor ?? { text: "", cursor: 0 };
    const layout = layoutEditor(editor, Math.max(1, width - 4));
    const active = s.active === key;
    const box = drawBox(title, layout, placeholder, editor.text === "", active, width);
    const at = target.kind === "ask" ? v.layout.lines.length : insertionLine(v, target.id);
    out.push({ key, target, at, layout, multiline, active, ...box });
  };
  for (const f of v.focusables) {
    const meta = registry[f.kind];
    const target: Target = { kind: "input", id: f.id };
    const open = !!s.drafts[fieldKey(target)];
    const own = meta?.interactive?.field;
    if (own && open) add(target, "", false, own(f.props).placeholder);
    if (!meta?.field) continue;
    const answered = (s.local[f.id] as FieldState | undefined)?.sent != null;
    if (answered && !open) continue;
    const { placeholder, multiline } = meta.field(f.props);
    add(target, "", multiline, placeholder);
  }
  for (const d of Object.values(s.drafts)) {
    if (d.target.kind === "comment") add(d.target, `comment on ${d.target.id}`, true);
    else if (d.target.kind === "ask") add(d.target, "ask the agent", true);
  }
  return out.sort((a, b) => a.at - b.at || ORDER[a.target.kind] - ORDER[b.target.kind]);
}

export type DisplayRow = { kind: "doc"; line: number } | { kind: "field"; box: FieldBox; row: number };
export type Display = { rows: DisplayRow[]; rowOfLine: number[]; boxStart: Map<FieldKey, number> };

export function display(s: State): Display {
  const v = view(s);
  const rows: DisplayRow[] = [];
  const rowOfLine: number[] = [];
  const boxStart = new Map<FieldKey, number>();
  if (!v) return { rows, rowOfLine, boxStart };
  const boxes = fields(s);
  let b = 0;
  const flush = (line: number) => {
    while (b < boxes.length && boxes[b]!.at <= line) {
      const box = boxes[b++]!;
      boxStart.set(box.key, rows.length);
      box.lines.forEach((_, row) => rows.push({ kind: "field", box, row }));
    }
  };
  for (let line = 0; line < v.layout.lines.length; line++) {
    flush(line);
    rowOfLine.push(rows.length);
    rows.push({ kind: "doc", line });
  }
  flush(Infinity);
  rowOfLine.push(rows.length);
  return { rows, rowOfLine, boxStart };
}
