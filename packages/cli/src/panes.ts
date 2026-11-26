import { linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PANE_VARS, type PaneVar, type Session } from "@pairtty/store/store";
import { MULTIPLEXERS, type Multiplexer, type Placement, type ViewerOpen } from "./config.ts";

/** What happened when pairtty tried to open a viewer pane. `opened` is the new pane's id, or null when the multiplexer prints none. */
export type Launch = { mux: Multiplexer } & ({ opened: string | null } | { starting: true } | { failed: string });

type Ran = { ok: true; out: string } | { ok: false; why: string };
type Split = (a: {
  pane: string;
  place: Placement;
  env: string[];
  command: string[];
  run: (sub: string[], args: string[]) => Ran;
}) => { ok: true; id: string | null } | { ok: false; why: string };

/** `paneVar` names the agent's pane; `binVar` points at another binary than `tool` on the PATH. */
type Entry = { paneVar: PaneVar; tool: string; binVar: string; split: Split };

// Renders a few seconds apart reach a viewer that is still starting and has not claimed its session yet.
const LAUNCH_GRACE_MS = 5000;

const SHELL_SAFE = /^[\w@%+=:,./-]+$/;
const quote = (s: string) => (SHELL_SAFE.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);
const shell = (argv: string[]) => argv.map(quote).join(" ");
const percent = (place: Placement, flag: string) => (place.ratio === undefined ? [] : [flag, String(Math.round(place.ratio * 100))]);
const withEnv = (env: string[], command: string[]) => (env.length ? ["env", ...env, ...command] : command);
const printed = (out: string) => out.trim() || null;

/** The command that runs this pairtty: the compiled binary itself, or bun with the CLI's source. */
export const self = () => (import.meta.path.startsWith("/$bunfs/") ? [process.execPath] : [process.execPath, join(import.meta.dir, "cli.ts")]);

const TABLE: Record<Multiplexer, Entry> = {
  herdr: {
    paneVar: "HERDR_PANE_ID",
    tool: "herdr",
    binVar: "HERDR_BIN_PATH",
    split({ pane, place, env, command, run }) {
      const ratio = place.ratio === undefined ? [] : ["--ratio", String(place.ratio)];
      const focus = place.focus ? "--focus" : "--no-focus";
      const made = run(
        ["pane", "split"],
        [pane, "--direction", place.direction, ...ratio, focus, "--cwd", process.cwd(), ...env.flatMap((kv) => ["--env", kv])],
      );
      if (!made.ok) return made;
      let id: unknown;
      try {
        id = JSON.parse(made.out).result.pane.pane_id;
      } catch {}
      if (typeof id !== "string") return { ok: false, why: `herdr pane split printed no pane id: ${made.out.trim().slice(0, 200)}` };
      const ran = run(["pane", "run"], [id, shell(command)]);
      return ran.ok ? { ok: true, id } : ran;
    },
  },
  tmux: {
    paneVar: "TMUX_PANE",
    tool: "tmux",
    binVar: "PAIRTTY_TMUX_BIN",
    split({ pane, place, env, command, run }) {
      const side = place.direction === "right" ? "-h" : "-v";
      const stay = place.focus ? [] : ["-d"];
      const r = run(
        ["split-window"],
        ["-t", pane, side, ...percent(place, "-p"), "-c", process.cwd(), "-P", "-F", "#{pane_id}", ...stay, shell(withEnv(env, command))],
      );
      return r.ok ? { ok: true, id: printed(r.out) } : r;
    },
  },
  zellij: {
    paneVar: "ZELLIJ_PANE_ID",
    tool: "zellij",
    binVar: "PAIRTTY_ZELLIJ_BIN",
    // zellij splits its focused pane, not a pane named by id, and sizes only floating panes.
    split({ place, env, command, run }) {
      const r = run(["action", "new-pane"], ["--direction", place.direction, "--cwd", process.cwd(), "--", ...withEnv(env, command)]);
      if (!r.ok) return r;
      if (!place.focus) run(["action", "focus-previous-pane"], []);
      return { ok: true, id: printed(r.out) };
    },
  },
  wezterm: {
    paneVar: "WEZTERM_PANE",
    tool: "wezterm",
    binVar: "PAIRTTY_WEZTERM_BIN",
    split({ pane, place, env, command, run }) {
      const side = place.direction === "right" ? "--right" : "--bottom";
      const r = run(["cli", "split-pane"], ["--pane-id", pane, side, ...percent(place, "--percent"), "--cwd", process.cwd(), "--", ...withEnv(env, command)]);
      if (!r.ok) return r;
      if (!place.focus) run(["cli", "activate-pane"], ["--pane-id", pane]);
      return { ok: true, id: printed(r.out) };
    },
  },
  kitty: {
    paneVar: "KITTY_WINDOW_ID",
    tool: "kitten",
    binVar: "PAIRTTY_KITTEN_BIN",
    // --match picks the tab and --next-to the window beside which the split goes.
    split({ pane, place, env, command, run }) {
      const location = `--location=${place.direction === "right" ? "vsplit" : "hsplit"}`;
      const stay = place.focus ? [] : ["--keep-focus"];
      const target = ["--match", `window_id:${pane}`, "--next-to", `id:${pane}`];
      const r = run(
        ["@", "launch"],
        ["--type=window", location, "--cwd", process.cwd(), ...percent(place, "--bias"), ...stay, ...target, "--", ...withEnv(env, command)],
      );
      return r.ok ? { ok: true, id: printed(r.out) } : r;
    },
  },
};

function runner(e: Entry) {
  const bin = process.env[e.binVar] || e.tool;
  return (sub: string[], args: string[]): Ran => {
    let r: Bun.SyncSubprocess<"pipe", "pipe">;
    try {
      r = Bun.spawnSync([bin, ...sub, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 5000 });
    } catch (e) {
      return { ok: false, why: `cannot run ${bin}: ${(e as Error).message}` };
    }
    const out = r.stdout.toString();
    if (r.exitCode === 0) return { ok: true, out };
    let message = r.stderr.toString().trim() || out.trim();
    try {
      message = JSON.parse(out).error.message ?? message;
    } catch {}
    return { ok: false, why: `${[e.tool, ...sub].join(" ")} exited ${r.exitCode ?? "on a signal"}${message ? `: ${message}` : ""}` };
  };
}

/**
 * Split the agent's pane and run `pairtty view` pinned to this session in the new one. `open = "pane"` uses the
 * multiplexer whose pane variable comes first in PANE_VARS, the one session names use. Returns null outside it.
 */
export function openViewer(ch: Session, v: Exclude<ViewerOpen, { open: "never" }>): Launch | null {
  const paneVar = PANE_VARS.find((k) => process.env[k]);
  const mux = v.open === "pane" ? MULTIPLEXERS.find((m) => TABLE[m].paneVar === paneVar) : v.open;
  const pane = mux && process.env[TABLE[mux].paneVar];
  if (!mux || !pane) return null;
  const claim = claimLaunch(ch);
  if (!claim) return { mux, starting: true };

  const env = process.env.PAIRTTY_HOME ? [`PAIRTTY_HOME=${process.env.PAIRTTY_HOME}`] : [];
  const r = TABLE[mux].split({ pane, place: v, env, command: [...self(), "view", "--session", ch.name], run: runner(TABLE[mux]) });
  if (r.ok) return { mux, opened: r.id };
  // Not removed: a show that read the launch before this one would then claim its number again.
  writeFileSync(claim, "0");
  return { mux, failed: r.why };
}

/**
 * Claim a launch as `launches/<n + 1>`, where n is the newest launch, unless n is younger than LAUNCH_GRACE_MS.
 * link(2) fails when another show claimed n + 1 first, and this one reads again (formal/decisions/0006).
 * Returns the claim's path, or null when a launch is recent.
 */
function claimLaunch(ch: Session): string | null {
  mkdirSync(ch.launches, { recursive: true });
  for (;;) {
    const last = Math.max(0, ...readdirSync(ch.launches).map(Number).filter(Number.isSafeInteger));
    let at = 0;
    try {
      at = Number(readFileSync(join(ch.launches, String(last)), "utf8"));
    } catch {}
    if (Date.now() - at < LAUNCH_GRACE_MS) return null;
    const claim = join(ch.launches, String(last + 1));
    const tmp = `${claim}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, String(Date.now()));
    try {
      linkSync(tmp, claim);
      return claim;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    } finally {
      rmSync(tmp, { force: true });
    }
  }
}
