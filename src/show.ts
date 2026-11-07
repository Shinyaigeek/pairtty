import { check, type LangError } from "./lang.ts";
import { newDocId, saveDoc, viewerRunning, type Channel } from "./store.ts";
import type { Doc } from "./types.ts";

export type Shown =
  | { ok: true; doc: Doc; statements: string[]; warnings: LangError[]; viewer: boolean }
  | { ok: false; errors: LangError[] };

/** Validate and store a doc. Shared by `pairtty show` and the MCP render_ui tool. Never starts a viewer. */
export function showSource(ch: Channel, source: string, opts: { baseDir: string; title?: string }): Shown {
  const r = check(source, { baseDir: opts.baseDir });
  if (!r.ok) return r;
  const doc: Doc = { id: newDocId(), channel: ch.name, title: opts.title ?? r.title, source, baseDir: opts.baseDir, createdAt: new Date().toISOString() };
  saveDoc(ch, doc);
  return { ok: true, doc, statements: r.statements, warnings: r.warnings, viewer: viewerRunning(ch) };
}
