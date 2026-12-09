import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { session } from "@pairtty/store/session/session.repository";
import { claimViewer, releaseViewer } from "@pairtty/store/viewers.repository";
import { listDocs, loadDoc } from "@pairtty/store/doc/doc.repository";
import type { Doc } from "@pairtty/store/doc/doc.model";
import type { Config } from "../src/config/config.model.ts";
import { loadConfig } from "../src/config/config.usecase.ts";
import { docToReplace, showSource } from "../src/show/show.usecase.ts";
import { endedBy, showStream, STREAM_WRITE_INTERVAL_MS } from "../src/show/stream.usecase.ts";
import { sandbox } from "./sandbox.ts";

const box = sandbox("stream");
let dir = "";
beforeEach(() => {
  dir = box.reset();
});
afterEach(releaseViewer);

function config(file = ""): Config {
  writeFileSync(process.env.PAIRTTY_CONFIG!, file);
  const r = loadConfig();
  if (!r.ok) throw new Error("the config did not load");
  return { ...r.config, store: { ...r.config.store, dailyPrune: false } };
}

const ch = () => session("s");
const bytes = (text: string) => new TextEncoder().encode(text);
const stored = (): Doc => loadDoc(ch(), listDocs(ch()).at(-1)!)!;
const LONGER_THAN_THE_INTERVAL = STREAM_WRITE_INTERVAL_MS * 3;

type Step = string | Uint8Array | (() => void | Promise<void>);
async function* input(steps: Step[]): AsyncGenerator<Uint8Array> {
  for (const step of steps) {
    if (typeof step === "function") await step();
    else yield typeof step === "string" ? bytes(step) : step;
  }
}
const stream = (steps: Step[], opts: { title?: string; replace?: Doc } = {}, c = config()) => showStream(ch(), input(steps), { baseDir: dir, ...opts }, c);

const CHUNKS = ["root = Stack([a, b])\na = Te", 'xt("one")\nb = Te', 'xt("two")\n'];
const WHOLE = CHUNKS.join("");

test("a chunk is stored as a streaming doc before the next one is read, under one id, and the end stores the checked program without the mark", async () => {
  const seen: Doc[] = [];
  const look = async () => {
    seen.push(stored());
    await Bun.sleep(LONGER_THAN_THE_INTERVAL);
  };
  const r = await stream([CHUNKS[0]!, look, CHUNKS[1]!, look, CHUNKS[2]!]);
  expect(seen.map((d) => [d.source, d.streaming])).toEqual([
    [CHUNKS[0]!, true],
    [CHUNKS[0]! + CHUNKS[1]!, true],
  ]);
  expect(listDocs(ch())).toEqual([seen[0]!.id]);
  if (!r.ok) throw new Error("the stream ended as an error");
  expect(r).toMatchObject({ statements: ["root", "a", "b"], warnings: [], viewer: "none", replaced: null });
  expect(r.doc).toEqual({ id: seen[0]!.id, createdAt: seen[0]!.createdAt, session: "s", title: undefined, source: WHOLE, baseDir: dir });
  expect(stored()).toEqual(JSON.parse(JSON.stringify(r.doc)));
});

test("chunks that arrive faster than the write interval are stored together, once the interval has passed, without waiting for another chunk", async () => {
  const seen: string[] = [];
  const look = () => void seen.push(stored().source);
  await stream([
    CHUNKS[0]!,
    look,
    CHUNKS[1]!,
    look,
    CHUNKS[2]!,
    look,
    () => Bun.sleep(LONGER_THAN_THE_INTERVAL),
    look,
    () => Bun.sleep(LONGER_THAN_THE_INTERVAL),
  ]);
  expect(seen).toEqual([CHUNKS[0]!, CHUNKS[0]!, CHUNKS[0]!, WHOLE]);
});

test("a stream that ends as an invalid program leaves its whole text stored without the mark, and returns the errors show returns", async () => {
  const text = 'root = Stack([a, b])\na = Nope("x")\n';
  const r = await stream([text]);
  expect(r).toEqual(showSource(ch(), text, { baseDir: dir }, config()));
  expect(r.ok).toBe(false);
  expect(listDocs(ch())).toHaveLength(1);
  expect(stored()).toMatchObject({ source: text });
  expect(stored().streaming).toBeUndefined();
});

test("a stream with no input stores nothing and is the error an empty program is", async () => {
  const r = await stream([]);
  expect(r).toEqual(showSource(ch(), "", { baseDir: dir }, config()));
  expect(listDocs(ch())).toEqual([]);
});

test("--title names the doc from the first chunk, and without it the title statement does once it has arrived", async () => {
  const titles: (string | undefined)[] = [];
  const look = async () => {
    titles.push(stored().title);
    await Bun.sleep(LONGER_THAN_THE_INTERVAL);
  };
  const r = await stream(['title = "Pl', look, 'an"\nroot = Te', look, 'xt("x")\n']);
  expect([...titles, r.ok && r.doc.title]).toEqual([undefined, "Plan", "Plan"]);
  const named = await stream(['title = "Plan"\nroot = Te', look, 'xt("x")\n'], { title: "Given" });
  expect([titles.at(-1), named.ok && named.doc.title]).toEqual(["Given", "Given"]);
});

test("a stream into --replace rewrites that doc from the first chunk and keeps its id and creation time", async () => {
  const first = showSource(ch(), 'root = Text("v1")', { baseDir: dir }, config());
  if (!first.ok) throw new Error("show rejected a valid program");
  const found = docToReplace(ch(), first.doc.id);
  if ("error" in found) throw new Error(found.error);
  const seen: Doc[] = [];
  const r = await stream(["root = Te", () => void seen.push(stored()), 'xt("v2")\n'], { replace: found.doc });
  expect(seen).toEqual([{ ...first.doc, title: undefined, source: "root = Te", streaming: true }].map((d) => JSON.parse(JSON.stringify(d))));
  expect(listDocs(ch())).toEqual([first.doc.id]);
  expect(r).toMatchObject({ ok: true, replaced: "newest", doc: { id: first.doc.id, createdAt: first.doc.createdAt, source: 'root = Text("v2")\n' } });
});

test("a character split across two chunks is stored whole", async () => {
  const text = 'root = Text("日本語")\n';
  const all = bytes(text);
  const cut = all.indexOf(0xe6) + 1;
  const r = await stream([all.slice(0, cut), all.slice(cut)]);
  expect(r.ok && r.doc.source).toBe(text);
});

const RISK = `[[components.define]]\nname = "Risk"\ndescription = "A risk."\nargs = [{ name = "text", type = "string" }]\nbody = "Callout(text)"\nexample = 'root = Risk("x")'\n`;

test("with a custom component, a statement that calls it is drawn once its line has ended, expanded", async () => {
  const seen: string[] = [];
  const look = async () => {
    seen.push(stored().source);
    await Bun.sleep(LONGER_THAN_THE_INTERVAL);
  };
  const head = 'root = Stack([a, b])\na = Text("one")\n';
  const r = await stream([`${head}b = Risk("half`, look, ' of it")\n', look], {}, config(RISK));
  expect(seen).toEqual([head, `${head}b = Callout("half of it")\n`]);
  expect(r.ok && r.doc.source).toBe(`${head}b = Callout("half of it")\n`);
});

test("a viewer pane is opened on the first chunk, not when the stream ends", async () => {
  const log = join(dir, "tmux.log");
  const tmux = join(dir, "tmux");
  writeFileSync(tmux, `#!/bin/sh\necho called >> ${log}\necho %7\n`, { mode: 0o755 });
  process.env.PAIRTTY_TMUX_BIN = tmux;
  process.env.TMUX_PANE = "%1";
  const open = config('[viewer]\nopen = "tmux"\n');
  let openedByFirstChunk = false;
  const r = await stream([CHUNKS[0]!, () => void (openedByFirstChunk = existsSync(log)), CHUNKS[1]!, CHUNKS[2]!], {}, open);
  expect(openedByFirstChunk).toBe(true);
  expect(readFileSync(log, "utf8")).toBe("called\n");
  expect(r.ok && r.viewer).toEqual({ mux: "tmux", opened: "%7" });
});

test("the line at the end says where the doc is when the stream ends, so a viewer opened meanwhile is the open viewer", async () => {
  const r = await stream([CHUNKS[0]!, () => claimViewer(ch()), CHUNKS[1]!, CHUNKS[2]!]);
  expect(r.ok && r.viewer).toBe("here");
});

test("input that is stopped ends where it is, so the doc is stored as it ends instead of staying marked as streaming", async () => {
  let stop = () => {};
  const stopped = new Promise<void>((resolve) => (stop = resolve));
  const never = () => new Promise<void>(() => {});
  const r = await showStream(ch(), endedBy(input(['root = Text("so far")\n', stop, never, "never read"]), stopped), { baseDir: dir }, config());
  expect(r.ok && r.doc.source).toBe('root = Text("so far")\n');
  expect(stored().streaming).toBeUndefined();
});

test("a stream into --replace that ends invalid puts the old doc back, as show --replace of a bad program leaves it", async () => {
  const first = showSource(ch(), 'root = Text("v1")', { baseDir: dir }, config());
  if (!first.ok) throw new Error("show rejected a valid program");
  const found = docToReplace(ch(), first.doc.id);
  if ("error" in found) throw new Error(found.error);
  const seen: Doc[] = [];
  const r = await stream(["root = Stack([a])\n", () => void seen.push(stored()), 'a = Nope("x")\n'], { replace: found.doc });
  expect(seen[0]).toMatchObject({ source: "root = Stack([a])\n", streaming: true });
  expect(r.ok).toBe(false);
  expect(stored()).toEqual(JSON.parse(JSON.stringify(first.doc)));
});

test("a title with an escape JSON does not have costs the title and not the stream", async () => {
  const r = await stream(['root = Text("x")\n', () => Bun.sleep(LONGER_THAN_THE_INTERVAL), 'title = "It\\\'s done"\n']);
  expect(r).toMatchObject({ ok: true, doc: { title: undefined } });
  expect(stored().streaming).toBeUndefined();
});
