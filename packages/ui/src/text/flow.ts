import { inline, wrapSpans } from "./inline.ts";
import { span, type Line } from "./span.ts";
import { charWidth, strWidth } from "./width.ts";

type Dir = "TD" | "LR";
type FlowEdge = { from: string; to: string; label: string };
type Graph = { ids: string[]; labels: Map<string, string>; edges: FlowEdge[] };

/** A vertex of the layered graph: a real node or a dummy that carries a long edge through a layer. */
type V = { key: string; real: boolean; layer: number; lines: string[]; pExt: number; sExt: number; s: number; order: number };
/** One hop of an edge between adjacent layers. */
type Seg = { edge: number; from: V; to: V; sFrom: number; sTo: number; track: number };

const U = 1,
  D = 2,
  L = 4,
  R = 8;
const BOX_CHARS: Record<number, string> = {
  [U]: "│",
  [D]: "│",
  [U | D]: "│",
  [L]: "─",
  [R]: "─",
  [L | R]: "─",
  [D | R]: "╭",
  [D | L]: "╮",
  [U | R]: "╰",
  [U | L]: "╯",
  [U | D | R]: "├",
  [U | D | L]: "┤",
  [L | R | D]: "┬",
  [L | R | U]: "┴",
  [U | D | L | R]: "┼",
};

type Cell = { ch: string; fg?: string; bold?: boolean; bits: number; owner: number };
const BOX = -1,
  TEXT = -3,
  SHARED = -2,
  EMPTY = -9;

class Grid {
  cells: Cell[][] = [];
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    for (let y = 0; y < h; y++) this.cells.push(Array.from({ length: w }, () => ({ ch: " ", bits: 0, owner: EMPTY })));
  }
  at(x: number, y: number): Cell | undefined {
    return this.cells[y]?.[x];
  }
  line(x: number, y: number, bits: number, owner: number) {
    const c = this.at(x, y);
    if (!c || c.owner === BOX || c.owner === TEXT) return;
    c.bits |= bits;
    c.owner = c.owner === EMPTY || c.owner === owner ? owner : SHARED;
    c.ch = BOX_CHARS[c.bits] ?? "┼";
    c.fg = "edge";
  }
  put(x: number, y: number, ch: string, owner: number, style: { fg?: string; bold?: boolean } = {}) {
    const c = this.at(x, y);
    if (!c) return;
    Object.assign(c, { ch, owner, bits: 0, fg: style.fg, bold: style.bold });
    if (charWidth(ch) === 2) {
      const n = this.at(x + 1, y);
      if (n) Object.assign(n, { ch: "", owner, bits: 0 });
    }
  }
  text(x: number, y: number, s: string, owner: number, style: { fg?: string; bold?: boolean } = {}) {
    for (const ch of s) {
      this.put(x, y, ch, owner, style);
      x += charWidth(ch);
    }
  }
  toLines(): Line[] {
    return this.cells.map((row) => {
      const line: Line = [];
      for (const c of row) {
        if (!c.ch) continue;
        const prev = line[line.length - 1];
        if (prev && prev.fg === c.fg && !!prev.bold === !!c.bold) prev.text += c.ch;
        else line.push(span(c.ch, { fg: c.fg, bold: c.bold }));
      }
      const last = line[line.length - 1];
      if (last) last.text = last.text.replace(/ +$/, "");
      return line.filter((s) => s.text);
    });
  }
}

/** Assign layers by longest path, reversing back edges found by DFS so cycles still lay out. */
function layering(g: Graph): { layer: Map<string, number>; reversed: Set<number> } {
  const out = new Map(g.ids.map((id) => [id, [] as number[]]));
  g.edges.forEach((e, i) => out.get(e.from)!.push(i));
  const reversed = new Set<number>();
  const state = new Map<string, 1 | 2>();
  const dfs = (v: string) => {
    state.set(v, 1);
    for (const i of out.get(v)!) {
      const w = g.edges[i]!.to;
      if (state.get(w) === 1) reversed.add(i);
      else if (!state.has(w)) dfs(w);
    }
    state.set(v, 2);
  };
  for (const id of g.ids) if (!state.has(id)) dfs(id);
  const layer = new Map(g.ids.map((id) => [id, 0]));
  for (let pass = 0; pass < g.ids.length; pass++) {
    let changed = false;
    g.edges.forEach((e, i) => {
      const [a, b] = reversed.has(i) ? [e.to, e.from] : [e.from, e.to];
      if (layer.get(b)! < layer.get(a)! + 1) {
        layer.set(b, layer.get(a)! + 1);
        changed = true;
      }
    });
    if (!changed) break;
  }
  return { layer, reversed };
}

type Layout = { grid: Grid; legend: string[] };

function layout(g: Graph, dir: Dir, maxLabel: number): Layout {
  const td = dir === "TD";
  const { layer, reversed } = layering(g);
  const nLayers = Math.max(0, ...layer.values()) + 1;
  const layers: V[][] = Array.from({ length: nLayers }, () => []);
  const verts = new Map<string, V>();
  for (const id of g.ids) {
    const lines = wrapSpans([span(g.labels.get(id) ?? id)], maxLabel).map((l) => l.map((s) => s.text).join(""));
    const v: V = { key: id, real: true, layer: layer.get(id)!, lines, pExt: 0, sExt: 0, s: 0, order: 0 };
    verts.set(id, v);
    layers[v.layer]!.push(v);
  }
  const legend: string[] = [];
  const segs: Seg[] = [];
  const chains: { edge: number; segs: Seg[] }[] = [];
  g.edges.forEach((e, i) => {
    if (e.from === e.to) {
      legend.push(`${g.labels.get(e.from) ?? e.from} ↺${e.label ? " " + e.label : ""}`);
      return;
    }
    const [a, b] = reversed.has(i) ? [verts.get(e.to)!, verts.get(e.from)!] : [verts.get(e.from)!, verts.get(e.to)!];
    let prev = a;
    const chain: Seg[] = [];
    for (let l = a.layer + 1; l <= b.layer; l++) {
      const next = l === b.layer ? b : { key: `~${i}.${l}`, real: false, layer: l, lines: [], pExt: 0, sExt: 1, s: 0, order: 0 };
      if (!next.real) layers[l]!.push(next);
      const seg = { edge: i, from: prev, to: next, sFrom: 0, sTo: 0, track: -1 };
      chain.push(seg);
      segs.push(seg);
      prev = next;
    }
    chains.push({ edge: i, segs: chain });
  });

  const ins = new Map<V, Seg[]>();
  const outs = new Map<V, Seg[]>();
  for (const s of segs) {
    (outs.get(s.from) ?? outs.set(s.from, []).get(s.from)!).push(s);
    (ins.get(s.to) ?? ins.set(s.to, []).get(s.to)!).push(s);
  }

  for (const ls of layers)
    for (const v of ls) {
      if (!v.real) continue;
      const ports = Math.max(ins.get(v)?.length ?? 0, outs.get(v)?.length ?? 0, 1);
      const textW = Math.max(...v.lines.map(strWidth));
      if (td) {
        v.sExt = Math.max(textW, ports * 2 - 1) + 4;
        v.pExt = v.lines.length + 2;
      } else {
        v.pExt = textW + 4;
        v.sExt = Math.max(v.lines.length, ports * 2 - 1) + 2;
      }
    }

  layers.forEach((ls) => ls.forEach((v, i) => (v.order = i)));
  const bary = (v: V, up: boolean) => {
    const ns = up ? (ins.get(v) ?? []).map((s) => s.from) : (outs.get(v) ?? []).map((s) => s.to);
    return ns.length ? ns.reduce((a, n) => a + n.order, 0) / ns.length : v.order;
  };
  for (let it = 0; it < 6; it++) {
    const up = it % 2 === 0;
    const seq = up ? layers.slice(1) : layers.slice(0, -1).reverse();
    for (const ls of seq) {
      const b = new Map(ls.map((v) => [v, bary(v, up)]));
      ls.sort((x, y) => b.get(x)! - b.get(y)! || x.order - y.order);
      ls.forEach((v, i) => (v.order = i));
    }
  }

  const gap = td ? 2 : 1;
  const center = (v: V) => v.s + v.sExt / 2;
  const place = (ls: V[], want: (v: V) => number) => {
    let cursor = -Infinity;
    for (const v of ls) {
      v.s = Math.max(Math.round(want(v) - v.sExt / 2), cursor);
      cursor = v.s + v.sExt + (v.real ? gap : 1);
    }
    const drift = ls.reduce((a, v) => a + (center(v) - want(v)), 0) / Math.max(1, ls.length);
    for (const v of ls) v.s -= Math.round(drift);
  };
  for (const ls of layers)
    place(ls, (v) => {
      const i = ls.indexOf(v);
      return ls.slice(0, i).reduce((a, u) => a + u.sExt + gap, 0) + v.sExt / 2;
    });
  for (let it = 0; it < 4; it++) {
    for (let l = 1; l < nLayers; l++)
      place(layers[l]!, (v) =>
        mean(
          (ins.get(v) ?? []).map((s) => center(s.from)),
          center(v),
        ),
      );
    for (let l = nLayers - 2; l >= 0; l--)
      place(layers[l]!, (v) =>
        mean(
          (outs.get(v) ?? []).map((s) => center(s.to)),
          center(v),
        ),
      );
  }
  const minS = Math.min(...layers.flat().map((v) => v.s));
  for (const v of layers.flat()) v.s -= minS;

  const portsOn = (v: V, list: Seg[] | undefined, side: "sFrom" | "sTo", other: (s: Seg) => V) => {
    if (!list) return;
    list.sort((a, b) => center(other(a)) - center(other(b)));
    if (!v.real) {
      for (const s of list) s[side] = v.s;
      return;
    }
    const inner = v.sExt - 2;
    const n = list.length;
    const start = v.s + 1 + Math.floor((inner - (n * 2 - 1)) / 2);
    list.forEach((s, k) => (s[side] = start + k * 2));
  };
  const assignPorts = () => {
    for (const v of layers.flat()) {
      portsOn(v, outs.get(v), "sFrom", (s) => s.to);
      portsOn(v, ins.get(v), "sTo", (s) => s.from);
    }
  };
  assignPorts();
  // Nudge a vertex by a cell or two when that turns its only incoming (or outgoing) hop into a straight line.
  const nudge = (v: V, delta: number, ls: V[]) => {
    const i = ls.indexOf(v);
    const prev = ls[i - 1],
      next = ls[i + 1];
    const s = v.s + delta;
    if (prev && s < prev.s + prev.sExt + 1) return false;
    if (next && s + v.sExt + 1 > next.s) return false;
    if (s < 0) return false;
    v.s = s;
    return true;
  };
  for (let pass = 0; pass < 2; pass++) {
    for (const ls of pass === 0 ? layers : [...layers].reverse()) {
      for (const v of ls) {
        const one = pass === 0 ? ins.get(v) : outs.get(v);
        if (one?.length !== 1) continue;
        if (pass === 1 && ins.get(v)?.some((x) => x.sFrom === x.sTo)) continue;
        const d = pass === 0 ? one[0]!.sFrom - one[0]!.sTo : one[0]!.sTo - one[0]!.sFrom;
        if (d && Math.abs(d) <= 3 && nudge(v, d, ls)) assignPorts();
      }
    }
  }

  const layerExt = layers.map((ls) => Math.max(1, ...ls.filter((v) => v.real).map((v) => v.pExt)));
  const chanLen: number[] = [];
  for (let l = 0; l < nLayers - 1; l++) {
    const cs = segs.filter((s) => s.from.layer === l);
    dodgePorts(cs);
    const crossing = cs.filter((s) => s.sFrom !== s.sTo);
    assignTracks(crossing);
    const tracks = Math.max(0, ...crossing.map((s) => s.track + 1));
    const labels = cs.filter((s) => s.to.real && g.edges[s.edge]!.label).map((s) => strWidth(g.edges[s.edge]!.label));
    chanLen.push(td ? Math.max(3, tracks + 2 + (labels.length ? 1 : 0)) : 1 + tracks + (labels.length ? Math.max(...labels) + 3 : 2) + 1);
  }
  const layerStart: number[] = [];
  let p = 0;
  for (let l = 0; l < nLayers; l++) {
    layerStart.push(p);
    p += layerExt[l]! + (chanLen[l] ?? 0);
  }
  const pTotal = p;
  const sTotal = Math.max(1, ...layers.flat().map((v) => v.s + v.sExt));
  const xy = (pp: number, ss: number): [number, number] => (td ? [ss, pp] : [pp, ss]);
  const [w, h] = xy(pTotal, sTotal);
  const grid = new Grid(w, h);

  for (const v of verts.values()) {
    const [x, y] = xy(layerStart[v.layer]!, v.s);
    const [bw, bh] = xy(v.pExt, v.sExt);
    const bs = { fg: "border" };
    grid.put(x, y, "╭", BOX, bs);
    grid.put(x + bw - 1, y, "╮", BOX, bs);
    grid.put(x, y + bh - 1, "╰", BOX, bs);
    grid.put(x + bw - 1, y + bh - 1, "╯", BOX, bs);
    for (let i = 1; i < bw - 1; i++) {
      grid.put(x + i, y, "─", BOX, bs);
      grid.put(x + i, y + bh - 1, "─", BOX, bs);
    }
    for (let j = 1; j < bh - 1; j++) {
      grid.put(x, y + j, "│", BOX, bs);
      grid.put(x + bw - 1, y + j, "│", BOX, bs);
      for (let i = 1; i < bw - 1; i++) grid.put(x + i, y + j, " ", BOX);
    }
    const top = y + 1 + Math.floor((bh - 2 - v.lines.length) / 2);
    v.lines.forEach((ln, k) => grid.text(x + Math.floor((bw - strWidth(ln)) / 2), top + k, ln, BOX, { bold: true }));
  }

  const arrows = td ? { fwd: "▼", back: "▲", outJ: "┬", inJ: "┴" } : { fwd: "▶", back: "◀", outJ: "├", inJ: "┤" };
  const polylines: { edge: number; pts: [number, number][] }[] = [];
  for (const { edge, segs: chain } of chains) {
    const first = chain[0]!;
    const last = chain[chain.length - 1]!;
    const pts: [number, number][] = [[layerStart[first.from.layer]! + first.from.pExt, first.sFrom]];
    for (const s of chain) {
      const chan = layerStart[s.from.layer]! + layerExt[s.from.layer]!;
      if (s.sFrom !== s.sTo) {
        pts.push([chan + 1 + s.track, s.sFrom], [chan + 1 + s.track, s.sTo]);
      }
    }
    pts.push([layerStart[last.to.layer]! - 1, last.sTo]);
    const xyPts = pts.map(([pp, ss]) => xy(pp, ss));
    for (let i = 0; i < xyPts.length - 1; i++) {
      const [x0, y0] = xyPts[i]!;
      const [x1, y1] = xyPts[i + 1]!;
      const dx = Math.sign(x1 - x0),
        dy = Math.sign(y1 - y0);
      const n = Math.abs(x1 - x0) + Math.abs(y1 - y0);
      for (let k = 0; k < n; k++) {
        const x = x0 + dx * k,
          y = y0 + dy * k;
        grid.line(x, y, dx > 0 ? R : dx < 0 ? L : dy > 0 ? D : U, edge);
        grid.line(x + dx, y + dy, dx > 0 ? L : dx < 0 ? R : dy > 0 ? U : D, edge);
      }
    }
    const [sx, sy] = xyPts[0]!;
    const [ex, ey] = xyPts[xyPts.length - 1]!;
    if (xyPts.length === 1 || (sx === ex && sy === ey)) grid.line(sx, sy, td ? U | D : L | R, edge);
    const [bx, by] = td ? [sx, sy - 1] : [sx - 1, sy];
    grid.put(bx, by, arrows.outJ, BOX, { fg: "border" });
    if (reversed.has(edge)) {
      grid.put(sx, sy, arrows.back, edge, { fg: "edge" });
      const [tx, ty] = td ? [ex, ey + 1] : [ex + 1, ey];
      grid.put(tx, ty, arrows.inJ, BOX, { fg: "border" });
    } else grid.put(ex, ey, arrows.fwd, edge, { fg: "edge" });
    polylines.push({ edge, pts: xyPts });
  }

  for (const { edge, pts } of polylines) {
    const label = g.edges[edge]!.label;
    if (!label) continue;
    if (!placeLabel(grid, pts, label, edge))
      legend.push(`${g.labels.get(g.edges[edge]!.from) ?? g.edges[edge]!.from} → ${g.labels.get(g.edges[edge]!.to) ?? g.edges[edge]!.to}: ${label}`);
  }
  return { grid, legend };
}

const mean = (xs: number[], fallback: number) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : fallback);

/**
 * A hop that ends in the same column where another hop starts would draw one merged line.
 * Shift the real endpoint's port by one cell to keep the two apart.
 */
function dodgePorts(segs: Seg[]) {
  const taken = () => new Set(segs.flatMap((s) => [s.sFrom, s.sTo]));
  const inside = (v: V, x: number) => x >= v.s + 1 && x <= v.s + v.sExt - 2;
  for (const s of segs) {
    if (!segs.some((o) => o !== s && o.edge !== s.edge && o.sFrom === s.sTo)) continue;
    const used = taken();
    const tryShift = (v: V, side: "sFrom" | "sTo") => {
      if (!v.real) return false;
      for (const d of [1, -1, 2, -2]) {
        const x = s[side] + d;
        if (inside(v, x) && !used.has(x)) {
          s[side] = x;
          return true;
        }
      }
      return false;
    };
    if (!tryShift(s.to, "sTo")) tryShift(s.from, "sFrom");
  }
}

/** Give each crossing segment in a channel a track so cross runs never overlap and no two runs share a column. */
function assignTracks(segs: Seg[]) {
  const lo = (s: Seg) => Math.min(s.sFrom, s.sTo);
  const hi = (s: Seg) => Math.max(s.sFrom, s.sTo);
  const sorted = [...segs].sort((a, b) => hi(a) - lo(a) - (hi(b) - lo(b)) || lo(a) - lo(b));
  const done: Seg[] = [];
  for (const s of sorted) {
    for (let k = 0; ; k++) {
      const clash = done.some(
        (o) => (o.track === k && lo(s) <= hi(o) + 1 && lo(o) <= hi(s) + 1) || (s.sFrom === o.sTo && k >= o.track) || (s.sTo === o.sFrom && k <= o.track),
      );
      if (!clash || k > segs.length * 2) {
        s.track = k;
        break;
      }
    }
    done.push(s);
  }
}

/** Write an edge label on its own horizontal run, or beside one of its vertical runs. */
function placeLabel(grid: Grid, pts: [number, number][], label: string, edge: number): boolean {
  const len = strWidth(label);
  const free = (x: number, y: number, allowOwn: boolean) => {
    const c = grid.at(x, y);
    return !!c && (c.owner === EMPTY || (allowOwn && c.owner === edge));
  };
  const fits = (x: number, y: number, allowOwn: boolean) => {
    for (let i = 0; i < len; i++) if (!free(x + i, y, allowOwn)) return false;
    return grid.at(x - 1, y)?.owner !== TEXT && grid.at(x + len, y)?.owner !== TEXT;
  };
  const runs: { horiz: boolean; a: [number, number]; b: [number, number] }[] = [];
  for (let i = 0; i < pts.length - 1; i++) runs.push({ horiz: pts[i]![1] === pts[i + 1]![1], a: pts[i]!, b: pts[i + 1]! });
  const order = [...runs.filter((r) => r.horiz).reverse(), ...runs.filter((r) => !r.horiz).reverse()];
  for (const r of order) {
    if (r.horiz) {
      const [x0, x1] = [Math.min(r.a[0], r.b[0]), Math.max(r.a[0], r.b[0])];
      const y = r.a[1];
      if (x1 - x0 - 1 < len + 2) continue;
      const mid = Math.floor((x0 + x1 - len) / 2);
      for (const x of [mid, mid - 1, mid + 1]) {
        if (x >= x0 + 2 && x + len <= x1 - 1 && fits(x, y, true)) {
          grid.text(x, y, label, TEXT, { fg: "label" });
          return true;
        }
      }
      continue;
    }
    const x = r.a[0];
    const [y0, y1] = [Math.min(r.a[1], r.b[1]), Math.max(r.a[1], r.b[1])];
    const rows = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i).sort((p, q) => Math.abs(p - (y0 + y1) / 2) - Math.abs(q - (y0 + y1) / 2));
    for (const y of rows) {
      for (const [lx, near, far] of [
        [x + 2, x + 1, x + 2 + len],
        [x - 1 - len, x - 1, x - 2 - len],
      ] as const) {
        const clear = (cx: number) => {
          const c = grid.at(cx, y);
          return !c || c.owner === EMPTY || c.owner === edge;
        };
        if (lx >= 0 && lx + len <= grid.w && fits(lx, y, false) && grid.at(near, y)?.owner === EMPTY && clear(far)) {
          grid.text(lx, y, label, TEXT, { fg: "label" });
          return true;
        }
      }
    }
  }
  return false;
}

function asList(g: Graph, width: number): Line[] {
  const name = (id: string) => g.labels.get(id) ?? id;
  const lines: Line[] = [];
  const linked = new Set(g.edges.flatMap((e) => [e.from, e.to]));
  for (const e of g.edges) {
    lines.push(
      ...wrapSpans([span(name(e.from), { bold: true }), span(e.label ? ` ─${e.label}→ ` : " → ", { fg: "edge" }), span(name(e.to), { bold: true })], width, [
        span("    "),
      ]),
    );
  }
  for (const id of g.ids) if (!linked.has(id)) lines.push(...wrapSpans([span(name(id), { bold: true })], width));
  return lines;
}

export type FlowProps = {
  edges: [string, string, string?][];
  nodes?: (string | [string, string])[];
  direction?: Dir;
  title?: string;
};

/** Edges must name declared nodes when `nodes` is given. */
export function checkFlow(props: FlowProps): string | undefined {
  if (!props.nodes) return undefined;
  const known = new Set(props.nodes.map((n) => (typeof n === "string" ? n : n[0])));
  for (const [a, b] of props.edges)
    for (const id of [a, b]) if (!known.has(id)) return `edge refers to unknown node "${id}" (declared nodes: ${[...known].join(", ")})`;
  return undefined;
}

/** Layered box-and-arrow diagram at `width` cells: the requested direction, then the other, then an arrow list. */
export function drawFlow(props: FlowProps, width: number): Line[] {
  const { edges, nodes } = props;
  const direction = props.direction ?? "TD";
  const ids: string[] = [];
  const labels = new Map<string, string>();
  for (const n of nodes ?? []) {
    const [id, label] = typeof n === "string" ? [n, n] : n;
    if (!ids.includes(id)) ids.push(id);
    labels.set(id, label);
  }
  for (const [a, b] of edges) for (const id of [a, b]) if (!ids.includes(id)) ids.push(id);
  const g: Graph = { ids, labels, edges: edges.map(([from, to, label]) => ({ from, to, label: label ?? "" })) };
  const lines: Line[] = props.title ? wrapSpans(inline(props.title, { bold: true }), width) : [];
  const other = direction === "TD" ? "LR" : "TD";
  for (const [dir, maxLabel] of [
    [direction, 20],
    [direction, 14],
    [direction, 10],
    [other, 14],
    [other, 10],
    [direction, 7],
    [other, 7],
  ] as const) {
    const res = layout(g, dir, maxLabel);
    if (res.grid.w <= width) {
      lines.push(...res.grid.toLines());
      for (const l of res.legend) lines.push(...wrapSpans([span("· ", { fg: "edge" }), span(l, { fg: "muted" })], width, [span("  ")]));
      return lines;
    }
  }
  return [...lines, ...asList(g, width)];
}
