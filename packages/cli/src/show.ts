import { check, type LangError } from "@pairtty/ui/lang";
import { newDocId, saveDoc, viewerSession, type Session } from "@pairtty/store/store";
import type { Doc } from "@pairtty/store/types";
import type { Config } from "./config.ts";
import { openInHerdr, type Launch } from "./herdr.ts";

/**
 * Whether the user sees the doc now: the viewer shows this session, another one, or no viewer runs.
 * With `[viewer] open = "herdr"`, a missing viewer is instead one pairtty opened, one still starting, or a failed launch.
 */
export type Viewer = "here" | { other: string } | "none" | Launch;

export type Shown = { ok: true; doc: Doc; statements: string[]; warnings: LangError[]; viewer: Viewer } | { ok: false; errors: LangError[] };

/** Validate and store a doc, then open a viewer if the config asks for it. Shared by `pairtty show` and the MCP render_ui tool. */
export function showSource(ch: Session, source: string, opts: { baseDir: string; title?: string }, config: Config): Shown {
  const r = check(source, { baseDir: opts.baseDir, components: config.components });
  if (!r.ok) return r;
  const doc: Doc = {
    id: newDocId(),
    session: ch.name,
    title: opts.title ?? r.title,
    source: r.source,
    baseDir: opts.baseDir,
    createdAt: new Date().toISOString(),
  };
  saveDoc(ch, doc);
  let viewer = where(ch);
  if (viewer === "none" && config.viewer.open === "herdr") viewer = openInHerdr(ch, config.viewer) ?? "none";
  return { ok: true, doc, statements: r.statements, warnings: r.warnings, viewer };
}

function where(ch: Session): Viewer {
  const v = viewerSession();
  return v === null ? "none" : v === ch.name ? "here" : { other: v };
}

/** One line telling the agent what the user sees, worded so it claims a pane was opened only when pairtty opened one. */
export function whereText(ch: Session, v: Viewer): string {
  if (v === "here") return "It is showing in the user's open pairtty viewer.";
  if (v === "none") return "No viewer is running, so the doc is stored; the user sees it when they run `pairtty view`. Do not say a pane was opened.";
  if (v === "starting") return "A viewer pane pairtty opened in herdr a moment ago is still starting; it will show this doc.";
  if ("opened" in v) return `No viewer was running, so pairtty opened one in a new herdr pane (${v.opened}); the doc is showing there.`;
  if ("failed" in v)
    return `No viewer is running and pairtty could not open one in herdr (${v.failed}), so the doc is stored; the user sees it when they run \`pairtty view\`. Do not say a pane was opened.`;
  return `The open viewer is on another session (${v.other}); this one is ${ch.name}. The user switches with s or the session button, or runs \`pairtty view --session ${ch.name}\`.`;
}

/** The same, as the one line `pairtty show` prints. */
export function showLine(ch: Session, id: string, v: Viewer): string {
  if (v === "here") return `shown ${id} in the open viewer`;
  if (v === "none") return `stored ${id}; no viewer is open (run \`pairtty view\` in a pane to see it)`;
  if (v === "starting") return `stored ${id}; the viewer pane pairtty opened in herdr a moment ago is starting`;
  if ("opened" in v) return `stored ${id}; opened a viewer in herdr pane ${v.opened}`;
  if ("failed" in v) return `stored ${id}; no viewer is open and pairtty could not open one in herdr: ${v.failed} (run \`pairtty view\` in a pane to see it)`;
  return `stored ${id} in session ${ch.name}; the open viewer is on ${v.other} (press s there to switch)`;
}
