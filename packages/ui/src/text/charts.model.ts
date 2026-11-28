import { inline, wrapSpans } from "./inline.model.ts";
import { span, type Line } from "./span.model.ts";
import { padEnd, strWidth, truncate } from "./width.model.ts";

const EIGHTHS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
const SPARK = "▁▂▃▄▅▆▇█";
const PALETTE = ["accent", "green", "yellow", "magenta", "cyan", "red"];

export function fmt(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${+(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${+(n / 1e3).toFixed(1)}k`;
  return Number.isInteger(n) ? String(n) : String(+n.toFixed(2));
}

function bar(value: number, max: number, width: number): string {
  if (max <= 0 || width <= 0) return "";
  const eighths = Math.round((Math.max(0, value) / max) * width * 8);
  return "█".repeat(Math.floor(eighths / 8)) + EIGHTHS[eighths % 8];
}

const titleLines = (text: string | undefined, width: number): Line[] => (text ? wrapSpans(inline(text, { bold: true }), width) : []);

export function drawBarChart(props: { data: [string, number][]; title?: string; unit?: string }, width: number): Line[] {
  const { data } = props;
  const unit = props.unit ?? "";
  const max = Math.max(...data.map(([, v]) => v), 0);
  const labelW = Math.min(Math.max(...data.map(([l]) => strWidth(l))), Math.max(3, Math.floor(width / 3)));
  const values = data.map(([, v]) => fmt(v) + unit);
  const valueW = Math.max(...values.map(strWidth));
  const barW = width - labelW - valueW - 3;
  const lines = titleLines(props.title, width);
  data.forEach(([label, v], i) => {
    if (barW < 1) {
      lines.push([span(truncate(label, width - valueW - 1)), span(" "), span(values[i]!, { fg: "muted" })]);
      return;
    }
    const b = bar(v, max, barW);
    lines.push([
      span(padEnd(truncate(label, labelW), labelW), { fg: "muted" }),
      span(" "),
      span(b, { fg: PALETTE[0] }),
      span(" ".repeat(barW - strWidth(b) + 1)),
      span(values[i]!, { bold: true }),
    ]);
  });
  return lines;
}

export function drawSparkline(props: { values: number[]; label?: string }, width: number): Line[] {
  const vals = props.values;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const label = props.label ? truncate(props.label, Math.floor(width / 3)) + " " : "";
  const stats = ` ${fmt(vals[vals.length - 1]!)} (${fmt(lo)}–${fmt(hi)})`;
  let room = width - strWidth(label) - strWidth(stats);
  const showStats = room >= 4;
  if (!showStats) room = width - strWidth(label);
  const n = Math.max(1, Math.min(vals.length, room));
  const sample = Array.from({ length: n }, (_, i) => vals[Math.floor((i * vals.length) / n)]!);
  const line = sample.map((v) => SPARK[hi === lo ? 3 : Math.round(((v - lo) / (hi - lo)) * 7)]).join("");
  return [[span(label, { fg: "muted" }), span(line, { fg: "accent" }), ...(showStats ? [span(stats, { fg: "muted" })] : [])]];
}

const BRAILLE_BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

export function drawLineChart(props: { series: [string, number[]][]; title?: string; height?: number; labels?: string[] }, width: number): Line[] {
  const { series, labels } = props;
  const all = series.flatMap(([, v]) => v);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const yLabels = [fmt(hi), fmt(lo)];
  const axisW = Math.max(...yLabels.map(strWidth)) + 1;
  const w = width - axisW - 1;
  const h = Math.max(2, Math.round(props.height ?? 8));
  const lines = titleLines(props.title, width);
  if (w < 4) {
    for (const [name, v] of series) lines.push(...wrapSpans(inline(`${name}: ${v.map(fmt).join(", ")}`), width));
    return lines;
  }
  const cells: { bits: number; color: string }[][] = Array.from({ length: h }, () => Array.from({ length: w }, () => ({ bits: 0, color: "" })));
  const dot = (x: number, y: number, color: string) => {
    if (x < 0 || y < 0 || x >= w * 2 || y >= h * 4) return;
    const c = cells[Math.floor(y / 4)]![Math.floor(x / 2)]!;
    c.bits |= BRAILLE_BITS[y % 4]![x % 2]!;
    c.color = color;
  };
  series.forEach(([, vals], si) => {
    const color = PALETTE[si % PALETTE.length]!;
    const px = (i: number) => (i / (vals.length - 1)) * (w * 2 - 1);
    const py = (v: number) => h * 4 - 1 - (hi === lo ? h * 2 : ((v - lo) / (hi - lo)) * (h * 4 - 1));
    for (let i = 0; i < vals.length - 1; i++) {
      const [x0, y0, x1, y1] = [px(i), py(vals[i]!), px(i + 1), py(vals[i + 1]!)];
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      for (let s = 0; s <= steps; s++) dot(Math.round(x0 + ((x1 - x0) * s) / steps), Math.round(y0 + ((y1 - y0) * s) / steps), color);
    }
  });
  cells.forEach((row, r) => {
    const yl = r === 0 ? yLabels[0]! : r === h - 1 ? yLabels[1]! : "";
    const line: Line = [span(yl.padStart(axisW - 1) + " ", { fg: "muted" }), span("┤", { fg: "border" })];
    for (const c of row) line.push(c.bits ? span(String.fromCodePoint(0x2800 + c.bits), { fg: c.color }) : span(" "));
    lines.push(line);
  });
  lines.push([span(" ".repeat(axisW)), span("└" + "─".repeat(w), { fg: "border" })]);
  if (labels && labels.length) {
    const first = truncate(labels[0]!, Math.floor(w / 2));
    const last = labels.length > 1 ? truncate(labels[labels.length - 1]!, w - strWidth(first) - 1) : "";
    lines.push([
      span(" ".repeat(axisW + 1)),
      span(first, { fg: "muted" }),
      span(" ".repeat(Math.max(1, w - strWidth(first) - strWidth(last)))),
      span(last, { fg: "muted" }),
    ]);
  }
  const legend: Line = [];
  series.forEach(([name], si) => legend.push(span(si ? "   " : ""), span("━━ ", { fg: PALETTE[si % PALETTE.length] }), span(name)));
  lines.push(...wrapSpans(legend, width));
  return lines;
}
