// Checks that herdr answers the viewer's kitty-graphics query and takes the image placeholders.
// Runs a throwaway named herdr session inside a private tmux server, so the user's own herdr
// session and workspaces are never touched, then stops and deletes it.
// Usage: bun scripts/herdr-kitty.ts [--bin path/to/pairtty]   (defaults to dist/pairtty)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const binIdx = process.argv.indexOf("--bin");
const BIN = binIdx > 0 ? process.argv[binIdx + 1]! : join(ROOT, "dist/pairtty");
const HOME = mkdtempSync(join(tmpdir(), "pairtty-herdr-"));
const SESSION = `pairtty-kitty-${process.pid}`;
const SOCK = `pairtty-herdr-${process.pid}`;
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("HERDR_")));

const sh = (cmd: string[]) => {
  const r = Bun.spawnSync(cmd, { env: { ...clean, PAIRTTY_HOME: HOME } });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const herdr = (...args: string[]) => sh(["herdr", "--session", SESSION, ...args]);
const visible = (pane: string) => herdr("pane", "read", pane, "--source", "visible").out;

let ok = false;
try {
  sh([BIN, "show", join(ROOT, "examples/media.oui")]);
  sh(["tmux", "-L", SOCK, "new-session", "-d", "-s", "h", "-x", "120", "-y", "40", `herdr --session ${SESSION}`]);
  let pane = "";
  for (let i = 0; i < 50 && !pane; i++) {
    await Bun.sleep(100);
    pane = (JSON.parse(herdr("pane", "list").out || "{}").result?.panes ?? [])[0]?.pane_id ?? "";
  }
  if (!pane) throw new Error("herdr session did not start");
  herdr("pane", "run", pane, `PAIRTTY_HOME=${HOME} ${BIN} view`);
  let screen = "";
  for (let i = 0; i < 50 && !screen.includes("brush stroke"); i++) {
    await Bun.sleep(100);
    screen = visible(pane);
  }
  const fallback = screen.includes("┌─image");
  ok = screen.includes("brush stroke") && !fallback;
  console.log(`${ok ? "PASS" : "FAIL"}  viewer in herdr detects kitty graphics and draws the Image as placeholder cells, not the text fallback`);
  if (!ok) console.log(screen);
  herdr("pane", "send-keys", pane, "q");
  await Bun.sleep(300);
} finally {
  sh(["herdr", "session", "stop", SESSION]);
  sh(["herdr", "session", "delete", SESSION]);
  sh(["tmux", "-L", SOCK, "kill-server"]);
  rmSync(join(process.env.TMUX_TMPDIR ?? "/tmp", `tmux-${process.getuid!()}`, SOCK), { force: true });
  rmSync(HOME, { recursive: true, force: true });
}
process.exit(ok ? 0 : 1);
