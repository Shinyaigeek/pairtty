import type { Anchor } from "@pairtty/ui/render/render.model";
import type { FieldState } from "@pairtty/ui/library.model";
import { registry } from "@pairtty/ui/registry.view";
import { renderDoc, renderStream } from "@pairtty/ui/render/render.view";
import type { Diagnostic, Layout, RenderOpts } from "@pairtty/ui/render/render.model";
import { wrapSpans } from "@pairtty/ui/text/inline.model";
import { span, withoutControls, type Line } from "@pairtty/ui/text/span.model";
import { strWidth, truncate } from "@pairtty/ui/text/width.model";
import type { Doc, StatementId } from "@pairtty/store/doc/doc.model";
import { lineToAnsi } from "./ansi.view.ts";
import { fieldWidth, layoutEditor, type EditorLayout } from "./editor.model.ts";
import { fieldKey, type FieldKey, type State, type Target } from "./state/state.model.ts";

export const GUTTER = 2;
export const RAIL = 3;
// herdr reports one column more than it draws, so the last column is never trusted.
const RIGHT_MARGIN = 1;
export const contentWidth = (s: State) => Math.max(1, s.cols - GUTTER - RAIL - RIGHT_MARGIN);
export const viewHeight = (s: State) => Math.max(1, s.rows - 2);

export type View = { layout: Layout; focusables: Anchor[] };

let memo: { key: unknown[]; view: View } | null = null;

function failure(e: unknown, width: number): Layout {
  const inner = Math.max(1, width - 2);
  const lines = [
    ...wrapSpans([span("✗ This doc could not be drawn", { fg: "red", bold: true })], inner),
    ...wrapSpans([span(withoutControls(e instanceof Error ? e.message : String(e)))], inner),
  ];
  return { lines: lines.map((l) => lineToAnsi([span("▌ ", { fg: "red" }), ...l])), anchors: [], images: [], regions: [] };
}

// Built from spans like `failure`: a message such as `Table(columns*: array)` would lose its asterisks to a component's inline markup.
function problems(diagnostics: Diagnostic[], width: number, below: boolean): string[] {
  if (!diagnostics.length) return [];
  const inner = Math.max(1, width - 2);
  const count = `⚠ ${diagnostics.length} problem${diagnostics.length > 1 ? "s" : ""} in what has arrived`;
  const lines = [
    ...wrapSpans([span(count, { fg: "yellow", bold: true })], inner),
    ...diagnostics.flatMap((d) => wrapSpans([span(d.statement ? `${d.statement}: ` : "", { fg: "muted" }), span(withoutControls(d.message))], inner)),
  ];
  return [...(below ? [""] : []), ...lines.map((l) => lineToAnsi([span("▌ ", { fg: "yellow" }), ...l]))];
}

function drawn(doc: Doc, width: number, opts: Omit<RenderOpts, "baseDir" | "onOverflow">): Layout {
  const all = { baseDir: doc.baseDir, ...opts };
  if (!doc.streaming) return renderDoc(doc.source, width, all);
  const { layout, diagnostics } = renderStream(doc.source, width, all);
  return { ...layout, lines: [...layout.lines, ...problems(diagnostics, width, layout.lines.length > 0)] };
}

export function view(s: State): View | null {
  if (!s.doc) return null;
  const typing = new Set(Object.values(s.drafts).flatMap((d) => (d.target.kind === "input" ? [d.target.id] : [])));
  // A string, so typing into a field that is already open keeps the memo.
  const key = [s.doc, contentWidth(s), s.local, s.vars, s.images, [...typing].sort().join("\n")];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.view;
  const local = s.local;
  let layout: Layout;
  // The only call into the renderer: a doc show never checked, or a component bug, is drawn as an error instead of ending the viewer.
  try {
    layout = drawn(s.doc, contentWidth(s), { files: s.files, images: s.images, local: (id) => local[id], vars: s.vars, typing: (id) => typing.has(id) });
  } catch (e) {
    layout = failure(e, contentWidth(s));
  }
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
