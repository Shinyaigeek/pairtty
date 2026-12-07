import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const BIN = join(ROOT, "dist/pairtty");
const OUT = join(ROOT, "docs/screenshots");
const COLS = 100;
const MEASURE_ROWS = 200;
const HOME = join(tmpdir(), `pairtty-screenshots-${process.getuid!()}`);
const SOCK = `pairtty-screenshots-${process.pid}`;

type Shot = { name: string; file: string; keys?: string[]; cols?: number };
const HERO: Shot = { name: "hero", file: join(OUT, "hero.oui"), keys: ["BTab", "Down", "Space"] };

const PAIR_AGENT_COLS = 46;
const PAIR_VIEW_COLS = 86;
const USER = "\x1b[1m";
const TOOL = "\x1b[35m";
const SAID = "\x1b[32m";
const DIM = "\x1b[2m";
const OFF = "\x1b[0m";
// What a person types to their agent and what the agent answers, for the pane next to the viewer in pair.svg.
// The words are written here; the viewer half is captured. The doc id is the one the site's hero shows.
const PAIR_AGENT = [
  `${DIM}your coding agent${OFF}`,
  ``,
  `${USER}> Sessions need a store. Draw the request${OFF}`,
  `${USER}  path, compare Redis, Postgres and DynamoDB${OFF}`,
  `${USER}  in a table, and ask me which to wire up.${OFF}`,
  ``,
  `${TOOL}●${OFF} pairtty ${TOOL}render_ui${OFF}`,
  `${DIM}  └ shown 0mw21ani8-0hxa7 in the open viewer${OFF}`,
  ``,
  `${SAID}●${OFF} The path and the three options are in`,
  `  the pane on the right. Postgres is already`,
  `  running, so it adds no service. Pick one`,
  `  there.`,
  ``,
  `${TOOL}●${OFF} pairtty ${TOOL}await_feedback${OFF}`,
  `${DIM}  └ pick_db: Postgres${OFF}`,
  ``,
  `${SAID}●${OFF} Postgres it is. I'll add a sessions table`,
  `  and a cron job for the TTL.`,
].join("\n");

const SHOTS: Shot[] = [
  HERO,
  ...readdirSync(join(ROOT, "examples"))
    .filter((f) => f.endsWith(".oui"))
    .sort()
    .map((f) => ({ name: basename(f, ".oui"), file: join(ROOT, "examples", f) })),
];

function run(cmd: string[], opts: { cwd?: string; env?: Record<string, string | undefined> } = {}): string {
  const r = Bun.spawnSync(cmd, { cwd: opts.cwd ?? ROOT, env: opts.env ?? process.env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")} failed (${r.exitCode}): ${r.stderr}`);
  return r.stdout.toString();
}
const tmux = (...args: string[]) => run(["tmux", "-L", SOCK, "-f", "/dev/null", ...args]);
const screen = () => tmux("capture-pane", "-p", "-t", "v");

async function settle(): Promise<string> {
  const end = Date.now() + 15_000;
  let last = "";
  for (;;) {
    const s = screen();
    if (s === last && s.includes("[Ask]")) return s;
    if (Date.now() > end) throw new Error(`the viewer never settled\n${s}`);
    last = s;
    await Bun.sleep(300);
  }
}

function fittedRows(s: string): number {
  const lines = s.replace(/\n$/, "").split("\n");
  let last = lines.length - 2;
  while (last > 0 && !lines[last]!.trim()) last--;
  return last + 3;
}

async function capture(shot: Shot): Promise<string> {
  rmSync(HOME, { recursive: true, force: true });
  const cwd = join(HOME, "pairtty");
  mkdirSync(cwd, { recursive: true });
  const own = {
    PAIRTTY_HOME: HOME,
    PAIRTTY_CONFIG: join(HOME, "config.toml"),
    PAIRTTY_SESSION: "readme",
    PAIRTTY_IMAGES: "0",
    PAIRTTY_MOUSE: "0",
    PAIRTTY_CLIPBOARD: "0",
  };
  const env: Record<string, string | undefined> = { ...process.env, ...own };
  for (const k of Object.keys(env)) if (/^(TMUX|HERDR|ZELLIJ|WEZTERM|KITTY)/.test(k)) delete env[k];
  run([BIN, "show", shot.file], { cwd, env });
  const vars = Object.entries(own).map(([k, v]) => `${k}=${v}`);
  const cols = String(shot.cols ?? COLS);
  tmux("new-session", "-d", "-s", "v", "-x", cols, "-y", String(MEASURE_ROWS), `env ${vars.join(" ")} ${BIN} view`);
  try {
    tmux("resize-window", "-t", "v", "-x", cols, "-y", String(fittedRows(await settle())));
    await settle();
    for (const k of shot.keys ?? []) tmux("send-keys", "-t", "v", k);
    await settle();
    return tmux("capture-pane", "-p", "-e", "-t", "v");
  } finally {
    tmux("kill-server");
  }
}

type Style = { fg?: string; bg?: string; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; reverse?: boolean };
type Cell = { ch: string; w: number; style: Style };

const FG = "#c0caf5";
const BG = "#1a1b26";
const BASIC = ["#15161e", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#a9b1d6"];
const BRIGHT = ["#414868", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#c0caf5"];
const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("");

function xterm256(n: number): string {
  if (n < 8) return BASIC[n]!;
  if (n < 16) return BRIGHT[n - 8]!;
  if (n >= 232) return hex(8 + (n - 232) * 10, 8 + (n - 232) * 10, 8 + (n - 232) * 10);
  const c = (v: number) => (v ? 55 + v * 40 : 0);
  const i = n - 16;
  return hex(c(Math.floor(i / 36)), c(Math.floor(i / 6) % 6), c(i % 6));
}

function applySgr(style: Style, params: number[]): Style {
  const s = { ...style };
  for (let i = 0; i < params.length; i++) {
    const p = params[i]!;
    if (p === 0) for (const k of Object.keys(s)) delete s[k as keyof Style];
    else if (p === 1) s.bold = true;
    else if (p === 2) s.dim = true;
    else if (p === 3) s.italic = true;
    else if (p === 4) s.underline = true;
    else if (p === 7) s.reverse = true;
    else if (p === 22) s.bold = s.dim = false;
    else if (p === 23) s.italic = false;
    else if (p === 24) s.underline = false;
    else if (p === 27) s.reverse = false;
    else if (p === 39) delete s.fg;
    else if (p === 49) delete s.bg;
    else if (p >= 30 && p <= 37) s.fg = BASIC[p - 30];
    else if (p >= 40 && p <= 47) s.bg = BASIC[p - 40];
    else if (p >= 90 && p <= 97) s.fg = BRIGHT[p - 90];
    else if (p >= 100 && p <= 107) s.bg = BRIGHT[p - 100];
    else if (p === 38 || p === 48) {
      const key = p === 38 ? "fg" : "bg";
      if (params[i + 1] === 2) {
        s[key] = hex(params[i + 2]!, params[i + 3]!, params[i + 4]!);
        i += 4;
      } else if (params[i + 1] === 5) {
        s[key] = xterm256(params[i + 2]!);
        i += 2;
      }
    }
  }
  return s;
}

// tmux drops trailing spaces even when they have a background, so a row whose last style has one is padded back to the pane width.
export function parse(ansi: string, cols = COLS): Cell[][] {
  let style: Style = {};
  return ansi
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => {
      const cells: Cell[] = [];
      for (const [, params, text] of line.matchAll(/\x1b\[([0-9;]*)m|([^\x1b]+)/g)) {
        if (params !== undefined) style = applySgr(style, params ? params.split(";").map(Number) : [0]);
        else for (const ch of text!) cells.push({ ch, w: Bun.stringWidth(ch), style });
      }
      let width = cells.reduce((w, c) => w + c.w, 0);
      if (style.bg) for (; width < cols; width++) cells.push({ ch: " ", w: 1, style });
      return cells;
    });
}

const CW = 8.4;
const LH = 18;
const FONT = 14;
const PAD = 16;
const BASELINE = 13.5;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const px = (v: number) => String(Math.round(v * 100) / 100);
const rect = (x: number, y: number, w: number, h: number, fill: string, extra = "") =>
  `<rect x="${px(x)}" y="${px(y)}" width="${px(w)}" height="${px(h)}" fill="${fill}"${extra}/>`;

function colours(style: Style): { fg: string; bg?: string } {
  const fg = style.fg ?? FG;
  return style.reverse ? { fg: style.bg ?? BG, bg: fg } : { fg, bg: style.bg };
}

const BLOCKS: Record<string, [xEighths: number, yEighths: number, wEighths: number, hEighths: number, opacity?: number]> = {
  "█": [0, 0, 8, 8],
  "░": [0, 0, 8, 8, 0.3],
};
for (let i = 1; i <= 7; i++) {
  BLOCKS[String.fromCharCode(0x2580 + i)] = [0, 8 - i, 8, i];
  BLOCKS[String.fromCharCode(0x2590 - i)] = [0, 0, i, 8];
}

// Strokes from the cell centre: arms up, right, down, left, `r` for a rounded corner, `h` heavy, `d` dashed.
const BOX: Record<string, string> = {
  "─": "-r-l",
  "━": "-r-lh",
  "│": "u-d-",
  "┆": "u-d-d",
  "┌": "-rd-",
  "┐": "--dl",
  "└": "ur--",
  "┘": "u--l",
  "├": "urd-",
  "┤": "u-dl",
  "┬": "-rdl",
  "┴": "ur-l",
  "┼": "urdl",
  "╭": "-rd-r",
  "╮": "--dlr",
  "╰": "ur--r",
  "╯": "u--lr",
};

function boxPath(arms: string, x: number, y: number, fg: string): string {
  const cx = x + CW / 2;
  const cy = y + LH / 2;
  const to: Record<string, [number, number]> = { u: [cx, y], r: [x + CW, cy], d: [cx, y + LH], l: [x, cy] };
  const on = arms
    .slice(0, 4)
    .split("")
    .filter((a) => a !== "-");
  const flags = arms.slice(4);
  const width = flags.includes("h") ? 2.4 : 1.2;
  const dash = flags.includes("d") ? ` stroke-dasharray="${px(LH / 6)}"` : "";
  const d =
    flags.includes("r") && on.length === 2
      ? `M${px(to[on[0]!]![0])} ${px(to[on[0]!]![1])}Q${px(cx)} ${px(cy)} ${px(to[on[1]!]![0])} ${px(to[on[1]!]![1])}`
      : on.map((a) => `M${px(cx)} ${px(cy)}L${px(to[a]![0])} ${px(to[a]![1])}`).join("");
  return `<path d="${d}" stroke="${fg}" stroke-width="${width}" fill="none"${dash}/>`;
}

type Placed = Cell & { col: number };

function groups(cells: Placed[], key: (c: Placed) => string | null): [string, Placed[]][] {
  const out: [string, Placed[]][] = [];
  let prev: string | null = null;
  for (const c of cells) {
    const k = key(c);
    if (k !== null && k === prev) out.at(-1)![1].push(c);
    else if (k !== null) out.push([k, [c]]);
    prev = k;
  }
  return out;
}

function text(cells: Placed[], y: number): string {
  const { style, col } = cells[0]!;
  const { fg } = colours(style);
  const attrs = [
    `x="${px(PAD + col * CW)}"`,
    `y="${px(y + BASELINE)}"`,
    `textLength="${px(cells.reduce((w, c) => w + c.w, 0) * CW)}"`,
    `lengthAdjust="spacingAndGlyphs"`,
    fg !== FG ? `fill="${fg}"` : "",
    style.bold ? `font-weight="bold"` : "",
    style.italic ? `font-style="italic"` : "",
    style.underline ? `text-decoration="underline"` : "",
    style.dim ? `opacity="0.6"` : "",
  ];
  return `<text ${attrs.filter(Boolean).join(" ")}>${esc(cells.map((c) => c.ch).join(""))}</text>`;
}

/** Two panes in one picture: `left` padded to `leftCols`, a border, then `right`. The shorter pane is padded with empty rows. */
export function beside(left: Cell[][], leftCols: number, right: Cell[][]): Cell[][] {
  const blank: Cell = { ch: " ", w: 1, style: {} };
  const border: Cell = { ch: "│", w: 1, style: { fg: BRIGHT[0] } };
  return Array.from({ length: Math.max(left.length, right.length) }, (_, r) => {
    const cells = left[r] ?? [];
    const width = cells.reduce((w, c) => w + c.w, 0);
    return [...cells, ...Array.from({ length: Math.max(0, leftCols - width) }, () => blank), border, blank, ...(right[r] ?? [])];
  });
}

export function svg(rows: Cell[][], name: string, cols = COLS, label = `pairtty view showing ${name}`): string {
  const width = cols * CW + 2 * PAD;
  const height = rows.length * LH + 2 * PAD;
  const back: string[] = [];
  const front: string[] = [];
  rows.forEach((row, r) => {
    const y = PAD + r * LH;
    let col = 0;
    const cells: Placed[] = row.map((c) => ({ ...c, col: (col += c.w) - c.w }));
    for (const [bg, run] of groups(cells, (c) => colours(c.style).bg ?? null)) back.push(rect(PAD + run[0]!.col * CW, y, run.length * CW, LH, bg));
    const blockKey = (c: Placed) => (BLOCKS[c.ch] ? `${c.ch}${colours(c.style).fg}${BLOCKS[c.ch]![2] === 8 ? "" : c.col}` : null);
    for (const [, run] of groups(cells, blockKey)) {
      const [bx, by, bw, bh, opacity] = BLOCKS[run[0]!.ch]!;
      const x = PAD + run[0]!.col * CW + (bx * CW) / 8;
      back.push(rect(x, y + (by * LH) / 8, (run.length * bw * CW) / 8, (bh * LH) / 8, colours(run[0]!.style).fg, opacity ? ` opacity="${opacity}"` : ""));
    }
    for (const c of cells) if (BOX[c.ch]) front.push(boxPath(BOX[c.ch]!, PAD + c.col * CW, y, colours(c.style).fg));
    // A text element per word and per wide character, so every glyph sits on its cell whatever the font's widths.
    let word = 0;
    const textKey = (c: Placed) => {
      if (BLOCKS[c.ch] || BOX[c.ch] || c.ch === " ") {
        word++;
        return null;
      }
      return c.w === 1 ? `${word}:${JSON.stringify(c.style)}` : `wide${c.col}`;
    };
    for (const [, run] of groups(cells, textKey)) front.push(text(run, y));
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px(width)}" height="${px(height)}" viewBox="0 0 ${px(width)} ${px(height)}" role="img" aria-label="${esc(label)}">`,
    `<rect width="100%" height="100%" rx="8" fill="${BG}"/>`,
    `<g shape-rendering="crispEdges">`,
    ...back,
    `</g>`,
    `<g font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, 'DejaVu Sans Mono', 'Noto Sans Mono CJK JP', monospace" font-size="${FONT}" fill="${FG}" xml:space="preserve">`,
    ...front,
    `</g>`,
    `</svg>`,
    ``,
  ].join("\n");
}

if (import.meta.main) {
  if (!existsSync(BIN)) {
    console.error("dist/pairtty is missing; run `bun run build` first");
    process.exit(1);
  }
  mkdirSync(OUT, { recursive: true });
  try {
    for (const shot of SHOTS) {
      const path = join(OUT, `${shot.name}.svg`);
      writeFileSync(path, svg(parse(await capture(shot)), shot.name));
      console.log(`wrote ${path}`);
    }
    const view = parse(await capture({ ...HERO, cols: PAIR_VIEW_COLS }), PAIR_VIEW_COLS);
    const pair = beside(parse(PAIR_AGENT, PAIR_AGENT_COLS), PAIR_AGENT_COLS, view);
    const label = "A coding agent's pane, where a person asks for a diagram and a table, next to pairtty view showing them";
    writeFileSync(join(OUT, "pair.svg"), svg(pair, "pair", PAIR_AGENT_COLS + 2 + PAIR_VIEW_COLS, label));
    console.log(`wrote ${join(OUT, "pair.svg")}`);
  } finally {
    rmSync(HOME, { recursive: true, force: true });
    rmSync(join(process.env.TMUX_TMPDIR ?? "/tmp", `tmux-${process.getuid!()}`, SOCK), { force: true });
  }
}
