import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageFiles } from "../packages/ui/src/image.repository.ts";
import type { Doc, DocId } from "../packages/store/src/doc/doc.model.ts";
import { frame } from "../packages/viewer/src/frame.view.ts";
import { changedRows, paint, type Painted } from "../packages/viewer/src/paint.view.ts";
import { initial, type State } from "../packages/viewer/src/state/state.model.ts";
import { reduce } from "../packages/viewer/src/state/state.usecase.ts";

const ROOT = join(import.meta.dir, "..");
const COLS = 120;
const ROWS = 40;
const SOURCE = readFileSync(join(ROOT, "examples/structured.oui"), "utf8");
const LINES = SOURCE.match(/[^\n]*\n?/g)!.filter(Boolean);

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const doc = (source: string, streaming: boolean): Doc => ({
  id: "d1" as DocId,
  session: "bench",
  source,
  baseDir: ROOT,
  createdAt: "",
  ...(streaming ? { streaming: true as const } : {}),
});
const painted = (s: State): Painted => ({ cols: s.cols, ...frame(s) });

function bytesPerChunk(rows: number, scrolledUp: boolean) {
  let s = initial({ cols: COLS, rows, images: false, files: imageFiles, session: "bench", pinned: true });
  s = reduce(s, { type: "docs", ids: ["d1" as DocId] }).state;
  const whole: number[] = [];
  const diff: number[] = [];
  const changed: number[] = [];
  let before: Painted | null = null;
  LINES.forEach((_, i) => {
    s = reduce(s, { type: "loaded", doc: doc(LINES.slice(0, i + 1).join(""), i < LINES.length - 1) }).state;
    if (scrolledUp && s.scroll > 0) s = reduce(s, { type: "key", key: { name: "char", ch: "g" } }).state;
    const next = painted(s);
    if (before) {
      whole.push(paint(null, next).length);
      diff.push(paint(before, next).length);
      changed.push(changedRows(before, next).length);
    }
    before = next;
  });
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  return `whole paint ${median(whole)} B median, ${sum(whole)} B in all; rows that differ ${median(diff)} B median, ${sum(diff)} B in all; ${median(changed)} of ${rows} rows change (median)`;
}

console.log(`examples/structured.oui (${Buffer.byteLength(SOURCE)} B) in ${LINES.length} chunks of one line, ${COLS} columns`);
console.log(`  ${ROWS + 30} rows, the doc fits:              ${bytesPerChunk(ROWS + 30, false)}`);
console.log(`  ${ROWS} rows, reader follows the end:    ${bytesPerChunk(ROWS, false)}`);
console.log(`  ${ROWS} rows, reader stays at the top:   ${bytesPerChunk(ROWS, true)}`);

async function latency(cmd: string[]) {
  const home = mkdtempSync(join(tmpdir(), "pairtty-stream-bench-"));
  const sock = `pairtty-stream-bench-${process.pid}`;
  const env = { ...process.env, PAIRTTY_HOME: home, PAIRTTY_SESSION: "bench", PAIRTTY_PRUNE: "0", PAIRTTY_IMAGES: "0", PAIRTTY_CONFIG: join(home, "none") };
  const tmux = (...args: string[]) => Bun.spawnSync(["tmux", "-L", sock, "-f", "/dev/null", ...args], { env }).stdout.toString();
  tmux("new-session", "-d", "-s", "b", "-x", String(COLS), "-y", String(ROWS), `${cmd.join(" ")} view`);
  const seen = async (text: string) => {
    while (!tmux("capture-pane", "-p", "-t", "b").includes(text)) await Bun.sleep(1);
  };
  await seen("No document yet");
  const show = Bun.spawn([...cmd, "show", "--stream"], { env, stdin: "pipe", stdout: "ignore", stderr: "ignore" });
  const N = 30;
  const names = Array.from({ length: N }, (_, i) => `s${i}`);
  show.stdin.write(`root = Stack([${names.join(", ")}])\n`);
  show.stdin.flush();
  await Bun.sleep(500);
  const ms: number[] = [];
  const poll: number[] = [];
  for (const name of names) {
    const t0 = performance.now();
    show.stdin.write(`${name} = Text("mark-${name}-end")\n`);
    show.stdin.flush();
    await seen(`mark-${name}-end`);
    ms.push(performance.now() - t0);
    const p0 = performance.now();
    tmux("capture-pane", "-p", "-t", "b");
    poll.push(performance.now() - p0);
    await Bun.sleep(300);
  }
  await show.stdin.end();
  await show.exited;
  tmux("kill-server");
  rmSync(home, { recursive: true, force: true });
  const sorted = [...ms].sort((a, b) => a - b);
  return `median ${median(ms).toFixed(1)} ms, min ${sorted[0]!.toFixed(1)} ms, max ${sorted.at(-1)!.toFixed(1)} ms (n=${N}; one look at the tmux pane takes ${median(poll).toFixed(1)} ms)`;
}

console.log("a chunk written to show --stream's stdin until the tmux pane of the viewer shows it, chunks 300 ms apart");
for (const [label, cmd] of [
  ["dist/pairtty", [join(ROOT, "dist/pairtty")]],
  ["bun packages/cli/src/cli.command.ts", ["bun", join(ROOT, "packages/cli/src/cli.command.ts")]],
] as const)
  console.log(`  ${label}: ${existsSync(cmd.at(-1)!) ? await latency([...cmd]) : "missing (run bun run build)"}`);
