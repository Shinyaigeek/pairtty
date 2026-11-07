import { check, type LangError } from "@pairtty/ui/lang";
import { newDocId, saveDoc, viewerSession, type Session } from "@pairtty/store/store";
import type { Doc } from "@pairtty/store/types";

/** Whether the user sees the doc now: the viewer shows this session, another one, or no viewer runs. */
export type Viewer = "here" | { other: string } | "none";

export type Shown =
  | { ok: true; doc: Doc; statements: string[]; warnings: LangError[]; viewer: Viewer }
  | { ok: false; errors: LangError[] };

/** Validate and store a doc. Shared by `pairtty show` and the MCP render_ui tool. Never starts a viewer. */
export function showSource(ch: Session, source: string, opts: { baseDir: string; title?: string }): Shown {
  const r = check(source, { baseDir: opts.baseDir });
  if (!r.ok) return r;
  const doc: Doc = { id: newDocId(), session: ch.name, title: opts.title ?? r.title, source, baseDir: opts.baseDir, createdAt: new Date().toISOString() };
  saveDoc(ch, doc);
  return { ok: true, doc, statements: r.statements, warnings: r.warnings, viewer: where(ch) };
}

function where(ch: Session): Viewer {
  const v = viewerSession();
  return v === null ? "none" : v === ch.name ? "here" : { other: v };
}

/** One line telling the agent what the user sees, worded so it never claims a pane was opened. */
export function whereText(ch: Session, v: Viewer): string {
  if (v === "here") return "It is showing in the user's open pairtty viewer.";
  if (v === "none") return "No viewer is running, so the doc is stored; the user sees it when they run `pairtty view`. Do not say a pane was opened.";
  return `The open viewer is on another session (${v.other}); this one is ${ch.name}. The user switches with s or the session button, or runs \`pairtty view --session ${ch.name}\`.`;
}
