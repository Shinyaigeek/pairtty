import { mock } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Store calls are synchronous, so a second process cannot run between two
 * syscalls of the first. `between` runs it inside a hook on the first one's
 * syscall instead. The mock also replaces this file's own `node:fs` import, so
 * the real functions are taken before it is installed.
 */
export const real = { ...fs };

const HELD = ["writeFileSync", "mkdirSync", "renameSync", "linkSync", "appendFileSync", "openSync", "rmSync", "readdirSync"] as const;
type Held = (typeof HELD)[number];
const hooks = new Map<Held, { match: (path: string) => boolean; run: () => void }>();

const held =
  <F extends (path: fs.PathLike | number, ...rest: never[]) => unknown>(name: Held, f: F) =>
  (path: fs.PathLike | number, ...rest: never[]) => {
    const hook = hooks.get(name);
    if (hook && typeof path === "string" && hook.match(path)) {
      hooks.delete(name);
      hook.run();
    }
    return f(path, ...rest);
  };

mock.module("node:fs", () => ({ ...real, ...Object.fromEntries(HELD.map((name) => [name, held(name, real[name] as never)])) }));

export const store = await import("../src/store.ts");
export const pruning = await import("../src/prune.ts");

/** Run `run` once, just before the next `name` call whose path `match` accepts. */
export function between(name: Held, match: (path: string) => boolean, run: () => void) {
  hooks.set(name, { match, run });
}

export function freshSession() {
  process.env.PAIRTTY_HOME = real.mkdtempSync(join(tmpdir(), "pairtty-held-"));
  hooks.clear();
  return store.session("s");
}

export const item = (text: string) => ({ docId: "d" as never, kind: "ask" as const, text, at: "2026-11-26T00:00:00Z" });
export const texts = (items: unknown[]) => items.map((f) => (f as { text: string }).text);
