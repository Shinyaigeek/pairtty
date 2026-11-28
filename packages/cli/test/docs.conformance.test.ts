import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quintTraces, type Step } from "@pairtty/store/conformance";
import { clearSession, session } from "@pairtty/store/session/session.repository";
import { listDocs, loadDoc } from "@pairtty/store/doc/doc.repository";
import type { Session } from "@pairtty/store/session/session.model";
import type { DocId } from "@pairtty/store/doc/doc.model";
import { loadConfig } from "../src/config/config.usecase.ts";
import type { Config } from "../src/config/config.model.ts";
import { docToReplace, showSource } from "../src/show/show.usecase.ts";

const SPEC = "formal/quint/DocSession/docSession.qnt";
const SOURCE = 'root = Text("x")';

function quietConfig(): Config {
  process.env.PAIRTTY_CONFIG = join(mkdtempSync(join(tmpdir(), "pairtty-conf-cfg-")), "none.toml");
  const r = loadConfig();
  if (!r.ok) throw new Error("the default config did not load");
  return { ...r.config, viewer: { open: "never" }, store: { ...r.config.store, dailyPrune: false } };
}

class Docs {
  ids = new Map<number, DocId>();
  created = new Map<number, string>();
  numberOf = (id: DocId) => [...this.ids].find(([, real]) => real === id)?.[0] ?? `unknown ${id}`;
}

function show(ch: Session, config: Config, title: string, replace?: Parameters<typeof showSource>[2]["replace"]) {
  const r = showSource(ch, SOURCE, { baseDir: "/", title, replace }, config);
  if (!r.ok) throw new Error(`showSource rejected ${SOURCE}`);
  return r.doc;
}

function apply(ch: Session, config: Config, docs: Docs, step: Step): boolean {
  const title = step.picks.title as string;
  switch (step.action) {
    case "show": {
      const n = (step.state.shown as number) - 1;
      const doc = show(ch, config, title);
      docs.ids.set(n, doc.id);
      docs.created.set(n, doc.createdAt);
      return false;
    }
    case "replace": {
      const n = step.picks.id as number;
      const found = docToReplace(ch, docs.ids.get(n) ?? `never-shown-${n}`);
      if ("error" in found) return true;
      show(ch, config, title, found.doc);
      return false;
    }
    case "clear":
      clearSession(ch);
      return false;
    case "list":
      return false;
    default:
      throw new Error(`no mapping for action ${step.action}`);
  }
}

test("show, replace and clear keep docs as the DocSession spec does", () => {
  const config = quietConfig();
  const traces = quintTraces(SPEC, "docSession", { seed: "0x70616972747479", traces: 200, steps: 15 });
  expect(traces.length).toBe(200);
  for (const [t, trace] of traces.entries()) {
    process.env.PAIRTTY_HOME = mkdtempSync(join(tmpdir(), "pairtty-conf-"));
    const ch = session("s");
    const docs = new Docs();
    const done: string[] = [];
    for (const step of trace.slice(1)) {
      done.push(step.action);
      const where = `trace ${t}, after ${done.join(" → ")}`;
      const refused = apply(ch, config, docs, step);
      const listed = listDocs(ch).map((id) => {
        const doc = loadDoc(ch, id);
        return { n: docs.numberOf(id), title: doc?.title, createdAt: doc?.createdAt };
      });
      const spec = step.state.docs as Map<number, { title: string; created: number }>;
      expect({ where, refused, listed }).toEqual({
        where,
        refused: step.state.refused as boolean,
        listed: [...spec.keys()].sort((a, b) => a - b).map((n) => ({ n, title: spec.get(n)!.title, createdAt: docs.created.get(spec.get(n)!.created) })),
      });
    }
  }
});

test("ClearIsFinal is open: a replace that loaded its doc before a clear writes the doc back after it", () => {
  const config = quietConfig();
  process.env.PAIRTTY_HOME = mkdtempSync(join(tmpdir(), "pairtty-conf-"));
  const ch = session("s");
  const first = show(ch, config, "a");
  const found = docToReplace(ch, first.id);
  clearSession(ch);
  if ("error" in found) throw new Error(found.error);
  show(ch, config, "b", found.doc);
  expect(listDocs(ch)).toEqual([first.id]);
});
