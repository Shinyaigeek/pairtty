// Builds dist/pairtty and links it, the skill, and the MCP server into this machine, so a later
// `bun run build` or skill edit reaches every agent without reinstalling. Safe to rerun.
// Usage: bun scripts/install-local.ts [--no-build]
import { existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const HOME = homedir();
const BIN = join(HOME, ".local/bin/pairtty");
const SKILL = join(ROOT, "skills/pairtty");

type Link = { path: string; target: string; needs: string };
// `needs` must already exist: a skill link is made only for agents installed here.
const LINKS: Link[] = [
  { path: BIN, target: join(ROOT, "dist/pairtty"), needs: HOME },
  { path: join(HOME, ".claude/skills/pairtty"), target: SKILL, needs: join(HOME, ".claude") },
  { path: join(HOME, ".agents/skills/pairtty"), target: SKILL, needs: join(HOME, ".agents") },
  { path: join(HOME, ".gemini/skills/pairtty"), target: SKILL, needs: join(HOME, ".gemini") },
];

const run = (cmd: string[]) => {
  const r = Bun.spawnSync(cmd, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
};

function link({ path, target, needs }: Link): string {
  if (!existsSync(needs)) return `skip    ${path} (no ${needs})`;
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && !stat.isSymbolicLink()) return `CONFLICT ${path} is a real file or directory; move it away and rerun`;
  if (stat && readlinkSync(path) === target) return `ok      ${path}`;
  if (stat) unlinkSync(path);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
  return `linked  ${path} -> ${target}`;
}

function mcp(): string {
  if (!Bun.which("claude")) return "skip    Claude Code MCP server (no `claude` on PATH)";
  const got = run(["claude", "mcp", "get", "pairtty"]);
  if (got.code === 0)
    return got.out.includes(BIN)
      ? "ok      Claude Code MCP server"
      : "CONFLICT Claude Code already has a pairtty MCP server with another command; `claude mcp remove pairtty` and rerun";
  const add = run(["claude", "mcp", "add", "-s", "user", "pairtty", "--", BIN, "mcp"]);
  return add.code === 0 ? `linked  Claude Code MCP server (user scope) -> ${BIN} mcp` : `CONFLICT claude mcp add failed: ${add.out.trim()}`;
}

if (!process.argv.includes("--no-build")) {
  const build = run(["bun", "scripts/build.ts"]);
  if (build.code !== 0) {
    console.error(build.out);
    process.exit(1);
  }
  console.log(build.out.trim());
}

const lines = [...LINKS.map(link), mcp()];
console.log(lines.join("\n"));
if (!(process.env.PATH ?? "").split(":").includes(dirname(BIN))) console.log(`note    ${dirname(BIN)} is not on PATH`);
process.exit(lines.some((l) => l.startsWith("CONFLICT")) ? 1 : 0);
