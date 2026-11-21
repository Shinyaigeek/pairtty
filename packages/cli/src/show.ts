import { check, type LangError } from "@pairtty/ui/lang";
import { claimDailyPrune, formatDuration } from "@pairtty/store/prune";
import { listDocs, liveViewers, loadDoc, newDocId, parseDocId, saveDoc, type Session } from "@pairtty/store/store";
import type { Doc } from "@pairtty/store/types";
import type { Config } from "./config.ts";
import { openViewer, self, type Launch } from "./panes.ts";

/**
 * Whether the user sees the doc now: a viewer shows this session, viewers show only other sessions, or no viewer runs.
 * With `[viewer] open` set, a session no viewer shows instead gets one pairtty opened, one still starting, or a failed launch.
 */
export type Viewer = "here" | { other: string[] } | "none" | Launch;

/** Which doc a replace rewrote, or null for a new doc. The newest is not always on screen: the user may browse history. */
export type Replaced = "newest" | "older" | null;

export type Shown =
  | { ok: true; doc: Doc; statements: string[]; warnings: LangError[]; viewer: Viewer; replaced: Replaced }
  | { ok: false; errors: LangError[] };

/** The doc a `--replace` id names in this session, or why there is none. */
export function docToReplace(ch: Session, raw: string): { doc: Doc } | { error: string } {
  const p = parseDocId(raw);
  if ("error" in p) return p;
  const doc = loadDoc(ch, p.id);
  return doc && doc.id === p.id ? { doc } : { error: `no doc ${p.id} in session ${ch.name}` };
}

/** Validate and store a doc, then open a viewer if the config asks for it. Shared by `pairtty show` and the MCP render_ui tool. */
export function showSource(
  ch: Session,
  source: string,
  opts: { baseDir: string; title?: string; replace?: Pick<Doc, "id" | "createdAt"> },
  config: Config,
): Shown {
  const r = check(source, { baseDir: opts.baseDir, components: config.components });
  if (!r.ok) return r;
  const doc: Doc = {
    id: opts.replace?.id ?? newDocId(),
    session: ch.name,
    title: opts.title ?? r.title,
    source: r.source,
    baseDir: opts.baseDir,
    createdAt: opts.replace?.createdAt ?? new Date().toISOString(),
  };
  saveDoc(ch, doc);
  let viewer = where(ch);
  if (viewer !== "here" && config.viewer.open !== "never") viewer = openViewer(ch, config.viewer) ?? viewer;
  pruneDaily(ch, config);
  const replaced: Replaced = !opts.replace ? null : listDocs(ch).at(-1) === doc.id ? "newest" : "older";
  return { ok: true, doc, statements: r.statements, warnings: r.warnings, viewer, replaced };
}

function pruneDaily(ch: Session, config: Config) {
  if (!config.store.dailyPrune || process.env.PAIRTTY_PRUNE === "0" || !claimDailyPrune()) return;
  const argv = [...self(), "prune", "--older-than", formatDuration(config.store.olderThanMs), "--session", ch.name];
  try {
    Bun.spawn(argv, { detached: true, stdio: ["ignore", "ignore", "ignore"] }).unref();
  } catch {}
}

function where(ch: Session): Viewer {
  const shown = new Set(liveViewers().map((v) => v.session));
  if (shown.has(ch.name)) return "here";
  return shown.size ? { other: [...shown].sort() } : "none";
}

/** One line telling the agent what the user sees, worded so it claims a pane was opened only when pairtty opened one. */
export function whereText(ch: Session, v: Viewer, replaced: Replaced): string {
  if (v === "here" && replaced === "older")
    return "A viewer shows this session. This doc is not its newest, so it redrew in place only if the user is on it, and they see the new version when they go back to it.";
  if (v === "here" && replaced === "newest")
    return "A viewer shows this session. It redraws this doc in place now if the user is on it, or when they go back to it from history.";
  if (v === "here") return "It is showing in the user's open pairtty viewer.";
  if (v === "none") return "No viewer is running, so the doc is stored; the user sees it when they run `pairtty view`. Do not say a pane was opened.";
  if ("starting" in v) return `A viewer pane pairtty opened in ${v.mux} a moment ago is still starting; it will show this doc.`;
  if ("opened" in v)
    return `No viewer showed this session, so pairtty opened one in a new ${v.mux} pane${v.opened ? ` (${v.opened})` : ""}; the doc is showing there.`;
  if ("failed" in v)
    return `No viewer shows this session and pairtty could not open one in ${v.mux} (${v.failed}), so the doc is stored; the user sees it when they run \`pairtty view\`. Do not say a pane was opened.`;
  const others =
    v.other.length === 1 ? `The open viewer is on another session (${v.other[0]})` : `The open viewers are on other sessions (${v.other.join(", ")})`;
  return `${others}; this one is ${ch.name}. The user switches with s or the session button, or runs \`pairtty view --session ${ch.name}\`.`;
}

/** The same, as the one line `pairtty show` prints. The id is always the second word, so an agent can take it from there. */
export function showLine(ch: Session, id: string, v: Viewer, replaced: Replaced): string {
  if (v === "here" && replaced === "older")
    return `replaced ${id} in the open viewer as an older doc (redrawn now if the user is on it, or when they go back to it)`;
  if (v === "here" && replaced === "newest") return `replaced ${id} in the open viewer (redrawn now if the user is on it, or when they go back to it)`;
  if (v === "here") return `shown ${id} in the open viewer`;
  if (v === "none") return `stored ${id} and no viewer is open (run \`pairtty view\` in a pane to see it)`;
  if ("starting" in v) return `stored ${id} while the viewer pane pairtty opened in ${v.mux} a moment ago is starting`;
  if ("opened" in v) return `stored ${id} and opened a viewer in a new ${v.mux} pane${v.opened ? ` ${v.opened}` : ""}`;
  if ("failed" in v)
    return `stored ${id} but no viewer shows this session and pairtty could not open one in ${v.mux}: ${v.failed} (run \`pairtty view\` in a pane to see it)`;
  if (v.other.length === 1) return `stored ${id} in session ${ch.name}; the open viewer is on ${v.other[0]} (press s there to switch)`;
  return `stored ${id} in session ${ch.name}; the open viewers are on other sessions: ${v.other.join(", ")} (press s in one to switch)`;
}
