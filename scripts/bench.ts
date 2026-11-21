// Cold start of `pairtty show`, first paint of `pairtty view`, and viewer RSS, for `bun packages/cli/src/cli.ts` and dist/pairtty.
// Usage: bun run build && bun scripts/bench.ts
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const N = Number(process.env.N ?? 20);

const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
  return `median ${q(0.5).toFixed(1)} ms, p90 ${q(0.9).toFixed(1)} ms, min ${s[0]!.toFixed(1)} ms (n=${s.length})`;
};

function time(cmd: string[], env: Record<string, string>) {
  const t0 = performance.now();
  const r = Bun.spawnSync(cmd, { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")} failed: ${r.stderr}`);
  return performance.now() - t0;
}

async function viewer(cmd: string[], home: string, t: Target) {
  const sock = `pairtty-bench-${process.pid}`;
  const trace = join(home, "trace");
  const paints: number[] = [];
  const outside: number[] = [];
  let rss = { first: 0, after: 0 };
  for (let i = 0; i < Math.min(N, 10); i++) {
    rmSync(trace, { force: true });
    const t0 = performance.now();
    Bun.spawnSync([
      "tmux",
      "-L",
      sock,
      "new-session",
      "-d",
      "-s",
      "b",
      "-x",
      "120",
      "-y",
      "40",
      `PAIRTTY_HOME=${home} PAIRTTY_TRACE=${trace} PAIRTTY_IMAGES=0 ${cmd.join(" ")} view`,
    ]);
    while (!Bun.spawnSync(["tmux", "-L", sock, "capture-pane", "-p", "-t", "b"]).stdout.toString().includes("Latency by service")) await Bun.sleep(2);
    outside.push(performance.now() - t0);
    while (!existsSync(trace)) await Bun.sleep(5);
    paints.push(Number(/first-paint-ms ([\d.]+)/.exec(readFileSync(trace, "utf8"))![1]));
    if (i === 0) {
      const pid = Number(readdirSync(join(home, "viewers"))[0]!.slice(0, -".json".length));
      const vmrss = () => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))![1]) / 1024;
      await Bun.sleep(300);
      rss.first = vmrss();
      for (const f of ["layout", "diagram", "charts", "code", "interactive", "structured"])
        Bun.spawnSync([...cmd, "show", join(t.root, `examples/${f}.oui`)], { env: { ...process.env, PAIRTTY_HOME: home } });
      for (let k = 0; k < 6; k++) Bun.spawnSync(["tmux", "-L", sock, "send-keys", "-t", "b", "["]);
      await Bun.sleep(1500);
      rss.after = vmrss();
    }
    Bun.spawnSync(["tmux", "-L", sock, "kill-server"]);
    await Bun.sleep(100);
  }
  rmSync(join(process.env.TMUX_TMPDIR ?? "/tmp", `tmux-${process.getuid!()}`, sock), { force: true });
  return { paints, outside, rss };
}

type Target = { label: string; cmd: string[]; root: string };
const targets: Target[] = [
  { label: "bun packages/cli/src/cli.ts", cmd: ["bun", join(ROOT, "packages/cli/src/cli.ts")], root: ROOT },
  { label: "dist/pairtty", cmd: [join(ROOT, "dist/pairtty")], root: ROOT },
];

for (const t of targets) {
  const { label, cmd } = t;
  if (!existsSync(cmd[cmd.length - 1]!)) {
    console.log(`${label}: missing (run bun run build)`);
    continue;
  }
  const home = mkdtempSync(join(tmpdir(), "pairtty-bench-"));
  const env = { PAIRTTY_HOME: home };
  const doc = join(t.root, `examples/structured.oui`);
  time([...cmd, "show", doc], env);
  const show = Array.from({ length: N }, () => time([...cmd, "show", doc], env));
  const feedback = Array.from({ length: N }, () => time([...cmd, "feedback"], env));
  const v = await viewer([...cmd], home, t);
  console.log(`${label}`);
  console.log(`  show (wall, process spawn to exit):  ${stats(show)}`);
  console.log(`  feedback (wall, no rendering code):  ${stats(feedback)}`);
  console.log(`  view first paint (in-process):       ${stats(v.paints)}`);
  console.log(`  view first paint (tmux, outside):    ${stats(v.outside)}`);
  console.log(`  view RSS: ${v.rss.first.toFixed(1)} MB after first paint, ${v.rss.after.toFixed(1)} MB after 7 docs + history browsing`);
  rmSync(home, { recursive: true, force: true });
}
const baseline = Array.from({ length: N }, () => time(["bun", "-e", "1"], {}));
console.log(`baseline: bun -e 1 (runtime start only): ${stats(baseline)}`);
const idle = Bun.spawn(["bun", "-e", "setInterval(() => {}, 1000)"]);
await Bun.sleep(500);
const idleRss = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${idle.pid}/status`, "utf8"))![1]) / 1024;
idle.kill();
console.log(`baseline: idle bun process RSS ${idleRss.toFixed(1)} MB`);
