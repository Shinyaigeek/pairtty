import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "@pairtty/store/store";
import type { ViewerOpen } from "./config.ts";

/** What happened when pairtty tried to open a viewer pane in herdr. */
export type Launch = { opened: string } | "starting" | { failed: string };

// Renders a few seconds apart reach a viewer that is still starting and has not claimed viewer.json yet.
const LAUNCH_GRACE_MS = 5000;

const SHELL_SAFE = /^[\w@%+=:,./-]+$/;
const quote = (s: string) => (SHELL_SAFE.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);

/** The command that runs this pairtty: the compiled binary itself, or bun with the CLI's source. */
const self = () => (import.meta.path.startsWith("/$bunfs/") ? [process.execPath] : [process.execPath, join(import.meta.dir, "cli.ts")]);

function herdr(args: string[]): { ok: true; out: string } | { ok: false; why: string } {
  const bin = process.env.HERDR_BIN_PATH || "herdr";
  let r: Bun.SyncSubprocess<"pipe", "pipe">;
  try {
    r = Bun.spawnSync([bin, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 5000 });
  } catch (e) {
    return { ok: false, why: `cannot run ${bin}: ${(e as Error).message}` };
  }
  const out = r.stdout.toString();
  if (r.exitCode === 0) return { ok: true, out };
  let message = r.stderr.toString().trim() || out.trim();
  try {
    message = JSON.parse(out).error.message ?? message;
  } catch {}
  return { ok: false, why: `herdr pane ${args[1]} exited ${r.exitCode ?? "on a signal"}${message ? `: ${message}` : ""}` };
}

/**
 * Split the agent's herdr pane and run `pairtty view` pinned to this session in the new one.
 * Returns null when the agent is not in a herdr pane.
 */
export function openInHerdr(ch: Session, v: Extract<ViewerOpen, { open: "herdr" }>): Launch | null {
  const pane = process.env.HERDR_PANE_ID;
  if (!pane) return null;
  const marker = join(ch.dir, "viewer-launch");
  try {
    if (Date.now() - Number(readFileSync(marker, "utf8")) < LAUNCH_GRACE_MS) return "starting";
  } catch {}
  writeFileSync(marker, String(Date.now()));

  const split = ["pane", "split", pane, "--direction", v.direction, ...(v.ratio === undefined ? [] : ["--ratio", String(v.ratio)])];
  split.push(v.focus ? "--focus" : "--no-focus", "--cwd", process.cwd());
  if (process.env.PAIRTTY_HOME) split.push("--env", `PAIRTTY_HOME=${process.env.PAIRTTY_HOME}`);
  const fail = (why: string): Launch => {
    rmSync(marker, { force: true });
    return { failed: why };
  };
  const made = herdr(split);
  if (!made.ok) return fail(made.why);
  let id: unknown;
  try {
    id = JSON.parse(made.out).result.pane.pane_id;
  } catch {}
  if (typeof id !== "string") return fail(`herdr pane split printed no pane id: ${made.out.trim().slice(0, 200)}`);
  const ran = herdr(["pane", "run", id, [...self(), "view", "--session", ch.name].map(quote).join(" ")]);
  return ran.ok ? { opened: id } : fail(ran.why);
}
