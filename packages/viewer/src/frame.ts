import type { ImagePlacement } from "@pairtty/ui/context";
import { registry } from "@pairtty/ui/registry";
import { clipLine, padLine, span, type Line } from "@pairtty/ui/text/span";
import { strWidth, truncate } from "@pairtty/ui/text/width";
import type { StatementId } from "@pairtty/store/types";
import { invert, lineToAnsi, sgr } from "./ansi.ts";
import { historyRows } from "./history.ts";
import { counter, currentMatch, highlightLine, matches, PROMPT, queryField, type Range } from "./search.ts";
import { cellsOf } from "./select.ts";
import type { State } from "./state.ts";
import { contentWidth, display, FIELD_LEFT, FIELD_TOP, GUTTER, view, viewHeight, type FieldKey } from "./view.ts";

export type FooterAction = "back" | "forward" | "history" | "ask" | "unfocus" | "session";

/** What a click at a cell means. The reducer turns a hit into a state change. */
export type Hit =
  | { kind: "block"; id: StatementId | null }
  | { kind: "comment"; id: StatementId }
  | { kind: "component"; id: StatementId; action: string }
  | { kind: "field"; key: FieldKey; row: number }
  | { kind: "field-button"; key: FieldKey; what: "send" | "cancel" }
  | { kind: "footer"; action: FooterAction }
  | { kind: "history"; index: number };

/** A rectangle of the screen, rows [top, bottom) and cells [left, right). Later regions sit on top of earlier ones. */
export type Region = { top: number; bottom: number; left: number; right: number; hit: Hit };

export type Frame = { lines: string[]; images: ImagePlacement[]; cursor: { row: number; col: number } | null; regions: Region[] };

const bar = (text: Line, cols: number) => lineToAnsi(padLine(clipLine(text, cols), cols), "barBg");

/** The block the pointer is over, from a hit: what hover highlights and a click focuses. */
export function blockOf(hit: Hit | null): StatementId | null {
  if (!hit) return null;
  if (hit.kind === "block" || hit.kind === "comment" || hit.kind === "component") return hit.id;
  return null;
}

/** The topmost region under a cell. Pure: the same frame always gives the same answer. */
export function hitAt(f: Frame, x: number, y: number): Hit | null {
  for (let i = f.regions.length - 1; i >= 0; i--) {
    const r = f.regions[i]!;
    if (y >= r.top && y < r.bottom && x >= r.left && x < r.right) return r.hit;
  }
  return null;
}

/** Other sessions that drew something since the viewer last looked at them, and that no other viewer shows. */
export const unread = (s: State) => s.sessions.filter((x) => x.name !== s.session && !x.viewer && s.seen && x.latest !== (s.seen[x.name] ?? null));
const labelOf = (s: State) => s.sessions.find((x) => x.name === s.session)?.label ?? s.session;

type Button = { text: string; short: string; action: FooterAction; on: boolean };

function footerButtons(s: State): Button[] {
  return [
    { text: "[Prev]", short: "[<]", action: "back", on: s.index > 0 },
    { text: "[Next]", short: "[>]", action: "forward", on: s.index < s.ids.length - 1 },
    { text: "[History]", short: "[Hist]", action: "history", on: s.ids.length > 0 },
    { text: "[Ask]", short: "[Ask]", action: "ask", on: !!s.doc },
    { text: "[Unfocus]", short: "[Unfocus]", action: "unfocus", on: s.focus !== null || s.active !== null },
  ];
}

const newerDocs = (s: State) => (s.index < 0 ? 0 : s.ids.length - 1 - s.index);

/** The footer text: the newer-docs lead, long and short, and the body in forms from fullest to barest. A notice is cut, never dropped. */
type Hint = { lead: [long: string, short: string]; body: string[]; notice?: boolean };
const NO_LEAD: Hint["lead"] = ["", ""];

function hint(s: State): Hint {
  if (s.mode.kind === "history") return { lead: NO_LEAD, body: ["Enter open · j/k move · Esc close", ""] };
  const n = newerDocs(s);
  const newer = n > 0 ? `${n} newer doc${n > 1 ? "s" : ""}` : "";
  const v = view(s);
  const box = s.active && display(s).rows.find((r) => r.kind === "field" && r.box.key === s.active);
  if (box && box.kind === "field") {
    const send = ["Enter send · Esc cancel", ""];
    return { lead: [newer, newer && `${n} newer`], body: box.box.multiline ? ["Enter send · ^J newline · Esc cancel", ...send] : send };
  }
  if (s.notice) return { lead: NO_LEAD, body: [s.notice], notice: true };
  const lead: Hint["lead"] = [newer && `${newer}: press ] to view`, newer && `${n} newer ]`];
  if (s.mode.kind === "search") {
    const count = counter(s);
    const query = `/${s.mode.editor.text} · ${count}`;
    return { lead, body: [`${query} · n next · N prev · Esc clear`, query, count] };
  }
  const focused = v?.focusables.find((f) => f.id === s.focus);
  if (!focused) return { lead, body: [`Tab focus · c comment${s.sessions.length > 1 ? " · s session" : ""} · q quit`, ""] };
  const meta = registry[focused.kind];
  const own = meta?.interactive?.hint ?? (meta?.field ? "Enter type" : "");
  return { lead, body: [`${focused.id}  ${own ? own + " · " : ""}c comment · y copy`, focused.id, ""] };
}

const joinParts = (...parts: string[]) => parts.filter(Boolean).join(" · ");

// The key help goes before the lead shortens, and the lead shortens before the body gives up a fact (README "Viewer: mouse and keys").
function fallbacks({ lead: [long, short], body: [full = "", ...less] }: Hint): string[] {
  const next = less[0] ?? full;
  return [...new Set([joinParts(long, full), joinParts(long, next), joinParts(short, next), ...less.slice(1).map((b) => joinParts(short, b))])];
}

/** Compose the whole screen for a state: header, scrolled content with gutter and fields, footer, and where clicks land. */
export function frame(s: State): Frame {
  const v = view(s);
  const d = display(s);
  const h = viewHeight(s);
  const cw = contentWidth(s);
  const images: ImagePlacement[] = [];
  const regions: Region[] = [];
  let cursor: Frame["cursor"] = null;
  const pos = s.ids.length ? `${s.index + 1}/${s.ids.length}` : "0/0";
  const title = s.doc ? (s.doc.title ?? `untitled · ${s.doc.createdAt.slice(11, 19)}`) : "waiting for a doc";
  const fresh = unread(s).length;
  const sessionText = `[⇄ ${truncate(labelOf(s), Math.max(8, Math.floor(s.cols / 3)))}${fresh ? ` ● ${fresh}` : ""}]`;
  const right = `${s.follow ? "" : "◀ history  "}${pos}  `;
  const left = ` pairtty  ${truncate(title, Math.max(1, s.cols - strWidth(right) - strWidth(sessionText) - 10))}`;
  const gap = Math.max(1, s.cols - strWidth(left) - strWidth(right) - strWidth(sessionText) - 1);
  const header = bar(
    [
      span(left, { bold: true, fg: "accent" }),
      span(" ".repeat(gap)),
      span(right, { fg: "muted" }),
      span(sessionText, fresh ? { fg: "yellow", bold: true } : { fg: "muted" }),
      span(" "),
    ],
    s.cols,
  );
  const sx = strWidth(left) + gap + strWidth(right);
  regions.push({ top: 0, bottom: 1, left: sx, right: sx + strWidth(sessionText), hit: { kind: "footer", action: "session" } });

  const body: string[] = [];
  if (s.mode.kind === "history") {
    const list = historyRows(s, s.mode);
    body.push(...list.lines);
    regions.push(...list.regions);
  } else if (!v) {
    const msg = ["", "  No document yet.", "", "  Ask your agent to show something, or run `pairtty show file.oui`."];
    for (let r = 0; r < h; r++) body.push(lineToAnsi([span(msg[r] ?? "", { fg: "muted" })]) + "\x1b[K");
  } else {
    const screenRow = (displayRow: number) => 1 + displayRow - s.scroll;
    const visible = (displayRow: number) => displayRow >= s.scroll && displayRow < s.scroll + h;
    const span_ = (a: { start: number; end: number }) => ({
      top: d.rowOfLine[a.start]!,
      bottom: a.end > a.start ? d.rowOfLine[a.end - 1]! + 1 : d.rowOfLine[a.start]!,
    });
    // Unclipped, a block taller than the screen takes the clicks on the header and the footer.
    const clipToBody = (a: { start: number; end: number }) => {
      const { top, bottom } = span_(a);
      return { top: Math.max(1, screenRow(top)), bottom: Math.min(1 + h, screenRow(bottom)) };
    };
    const focus = v.focusables.find((f) => f.id === s.focus);
    const focusRows = focus ? span_(focus) : null;
    const commentedStarts = new Set(v.focusables.filter((f) => s.commented.includes(f.id)).map((f) => d.rowOfLine[f.start]));
    for (const im of v.layout.images) {
      const row = d.rowOfLine[im.line]!;
      if (row < s.scroll + h && row + im.rows > s.scroll) images.push(im);
    }

    regions.push({ top: 1, bottom: 1 + h, left: 0, right: s.cols, hit: { kind: "block", id: null } });
    for (const a of v.focusables)
      regions.push({ ...clipToBody(a), left: a.left === 0 ? 0 : GUTTER + a.left, right: GUTTER + a.right, hit: { kind: "block", id: a.id } });
    for (const r of v.layout.regions)
      regions.push({ ...clipToBody(r), left: GUTTER + r.left, right: GUTTER + r.right, hit: { kind: "component", id: r.id, action: r.action } });

    const found = new Map<number, Range[]>();
    const at = currentMatch(s);
    matches(s).forEach((m, i) => found.set(m.line, [...(found.get(m.line) ?? []), { from: m.from, to: m.to, current: i === at }]));

    const marked = [...new Set([s.focus, s.hover])].flatMap((id) => v.focusables.filter((f) => f.id === id));
    const markerAt = new Map<number, StatementId>();
    for (const a of marked) {
      const { top, bottom } = span_(a);
      const row = Math.max(top, s.scroll);
      if (row >= bottom || !visible(row)) continue;
      markerAt.set(row, a.id);
      regions.push({ top: screenRow(row), bottom: screenRow(row) + 1, left: GUTTER + cw + 1, right: GUTTER + cw + 3, hit: { kind: "comment", id: a.id } });
    }

    for (let r = 0; r < h; r++) {
      const i = s.scroll + r;
      const row = d.rows[i];
      if (row === undefined) {
        body.push("\x1b[0m\x1b[K");
        continue;
      }
      const marker = markerAt.has(i) ? " " + sgr("accent") + "💬" : "";
      const cells = s.selection && cellsOf(s.selection, i, cw);
      const selected = (line: string) => (cells ? invert(line, cells[0], cells[1], cw) : line);
      if (row.kind === "field") {
        const { box } = row;
        const line = selected(lineToAnsi(box.lines[row.row]!));
        const gutter = box.active ? sgr("accent") + "▌ " : "  ";
        body.push(gutter + "\x1b[0m" + line + "\x1b[0m" + marker + "\x1b[0m\x1b[K");
        for (const hit of box.hits.filter((x) => x.row === row.row))
          regions.push({
            top: 1 + r,
            bottom: 2 + r,
            left: GUTTER + hit.left,
            right: GUTTER + hit.right,
            hit: hit.what === "text" ? { kind: "field", key: box.key, row: row.row - FIELD_TOP } : { kind: "field-button", key: box.key, what: hit.what },
          });
        if (box.active && row.row === FIELD_TOP + box.layout.cursor.row) cursor = { row: 1 + r, col: GUTTER + FIELD_LEFT + box.layout.cursor.col };
        continue;
      }
      const line = selected(highlightLine(v.layout.lines[row.line]!, found.get(row.line) ?? [], cw));
      const inFocus = !!focusRows && i >= focusRows.top && i < focusRows.bottom;
      const gutter = inFocus ? sgr("accent") + "▌ " : commentedStarts.has(i) ? sgr("label") + "✎ " : "  ";
      const pad = Math.max(0, cw - strWidth(line.replace(/\x1b\[[0-9;]*m/g, "")));
      body.push(gutter + "\x1b[0m" + line + "\x1b[0m" + (marker ? " ".repeat(pad) + marker + "\x1b[0m" : "") + "\x1b[K");
    }
  }

  if (s.mode.kind === "search" && s.mode.typing) {
    const { text, caret } = queryField(s, s.mode.editor);
    const count = counter(s);
    const pad = " ".repeat(Math.max(0, s.cols - strWidth(PROMPT) - 1 - strWidth(text) - strWidth(count)));
    const footer = bar([span(PROMPT, { fg: "accent", bold: true }), span(text + pad, { fg: "fg" }), span(count, { fg: "muted" })], s.cols);
    return { lines: [header, ...body, footer], images, cursor: { row: 1 + h, col: strWidth(PROMPT) + caret }, regions };
  }

  const total = d.rows.length;
  const pct = total > h && s.mode.kind !== "history" ? ` ${Math.round(((s.scroll + h) / total) * 100)}% ` : "";
  const limit = s.cols - strWidth(pct);
  const all = footerButtons(s);
  const label = (b: Button, short: boolean) => (short ? b.short : b.text);
  const room = (short: boolean) => limit - 2 - all.reduce((w, b) => w + strWidth(label(b, short)) + 1, 0);
  const fits = (text: string, short: boolean) => strWidth(text) <= room(short);
  const hinted = hint(s);
  const texts = fallbacks(hinted);
  const barest = texts.at(-1)!;
  const short = !fits(hinted.notice ? "" : barest, false);
  const text = texts.find((t) => fits(t, short)) ?? (hinted.notice ? truncate(barest, Math.max(0, room(short))) : "");
  const buttons: Line = [span(" ")];
  let x = 1;
  for (const b of all) {
    const t = label(b, short);
    if (x + strWidth(t) > limit) break;
    buttons.push(span(t, b.on ? { fg: "accent", bold: true } : { fg: "muted", dim: true }), span(" "));
    regions.push({ top: 1 + h, bottom: 2 + h, left: x, right: x + strWidth(t), hit: { kind: "footer", action: b.action } });
    x += strWidth(t) + 1;
  }
  const footer: Line = [...buttons, span(" " + text, { fg: (s.notice || newerDocs(s) > 0) && !s.active ? "yellow" : "muted" })];
  const filled = padLine(clipLine(footer, limit), limit);
  return { lines: [header, ...body, bar([...filled, span(pct, { fg: "muted" })], s.cols)], images, cursor, regions };
}
