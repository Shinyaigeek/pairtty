import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { session } from "@pairtty/store/session/session.repository";
import { claimViewer, releaseViewer } from "@pairtty/store/viewers.repository";
import { loadDoc } from "@pairtty/store/doc/doc.repository";
import type { Config } from "../src/config/config.model.ts";
import { loadConfig } from "../src/config/config.usecase.ts";
import { docToReplace, showSource } from "../src/show/show.usecase.ts";
import { sandbox } from "./sandbox.ts";

const box = sandbox("show");
let dir = "";
beforeEach(() => {
  dir = box.reset();
});
afterEach(releaseViewer);

function config(over: Partial<Config> = {}): Config {
  const r = loadConfig();
  if (!r.ok) throw new Error("the default config did not load");
  return { ...r.config, store: { ...r.config.store, dailyPrune: false }, ...over };
}

const show = (name: string, c = config(), replace?: Parameters<typeof showSource>[2]["replace"]) => {
  const r = showSource(session(name), 'root = Text("hi")', { baseDir: dir, title: "t", replace }, c);
  if (!r.ok) throw new Error("showSource rejected a valid program");
  return r;
};

test("a doc shown while this session's viewer runs is here, and a viewer on another session is named", () => {
  claimViewer(session("s"));
  expect(show("s").viewer).toBe("here");
  claimViewer(session("b"));
  expect(show("s").viewer).toEqual({ other: ["b"] });
  releaseViewer();
  expect(show("s").viewer).toBe("none");
});

test("with open set and no viewer, show opens one in the agent's multiplexer; with no multiplexer it stays none", () => {
  const tmux = join(dir, "tmux");
  writeFileSync(tmux, "#!/bin/sh\necho %7\n", { mode: 0o755 });
  process.env.PAIRTTY_TMUX_BIN = tmux;
  const open = config({ viewer: { open: "tmux", direction: "right", focus: false } });
  expect(show("s", open).viewer).toBe("none");
  process.env.TMUX_PANE = "%1";
  expect(show("s", open).viewer).toEqual({ mux: "tmux", opened: "%7" });
  claimViewer(session("s"));
  expect(show("s", open).viewer).toBe("here");
});

test("a replace keeps the doc's id and creation time, and says whether it is still the newest", () => {
  const first = show("s").doc;
  const found = docToReplace(session("s"), first.id);
  if ("error" in found) throw new Error(found.error);
  const again = show("s", config(), found.doc);
  expect([again.doc.id, again.doc.createdAt, again.replaced]).toEqual([first.id, first.createdAt, "newest"]);
  show("s");
  expect(show("s", config(), found.doc).replaced).toBe("older");
  expect(show("s").replaced).toBeNull();
  expect(loadDoc(session("s"), first.id)?.title).toBe("t");
});

test("docToReplace refuses an id that is malformed or not in the session", () => {
  const { doc } = show("s");
  expect(docToReplace(session("other"), doc.id)).toEqual({ error: `no doc ${doc.id} in session other` });
  expect(docToReplace(session("s"), "../x")).toHaveProperty("error");
});

test("a program with errors is not stored", () => {
  const r = showSource(session("s"), "root = Nope()", { baseDir: dir }, config());
  expect(r.ok).toBe(false);
  expect(existsSync(session("s").docs)).toBe(false);
});

function staleSession(name: string) {
  show(name);
  const old = (Date.now() - 30 * 86_400_000) / 1000;
  const ch = session(name);
  for (const f of readdirSync(ch.docs)) utimesSync(join(ch.docs, f), old, old);
  for (const f of readdirSync(ch.dir)) if (statSync(join(ch.dir, f)).isFile()) utimesSync(join(ch.dir, f), old, old);
  return ch;
}

async function until(ok: () => boolean, ms = 10_000) {
  for (const end = Date.now() + ms; !ok(); await Bun.sleep(20)) if (Date.now() > end) throw new Error("timed out");
}

test("the first show of the day starts a prune in the background that removes idle sessions", async () => {
  const old = staleSession("old");
  delete process.env.PAIRTTY_PRUNE;
  const daily = config({ store: { dailyPrune: true, olderThanMs: 7 * 86_400_000 } });
  show("s", daily);
  expect(existsSync(join(process.env.PAIRTTY_HOME!, "last-prune"))).toBe(true);
  await until(() => !existsSync(old.dir));
  expect(existsSync(session("s").dir)).toBe(true);
});

test("PAIRTTY_PRUNE=0 or prune = false in the config keeps show from pruning", async () => {
  const old = staleSession("old");
  show("s", config({ store: { dailyPrune: true, olderThanMs: 86_400_000 } }));
  delete process.env.PAIRTTY_PRUNE;
  show("s", config({ store: { dailyPrune: false, olderThanMs: 86_400_000 } }));
  expect(existsSync(join(process.env.PAIRTTY_HOME!, "last-prune"))).toBe(false);
  expect(existsSync(old.dir)).toBe(true);
});
