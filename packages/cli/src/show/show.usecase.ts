import { check } from "@pairtty/ui/lang/lang.usecase";
import { claimDailyPrune } from "@pairtty/store/prune/prune.repository";
import { formatDuration } from "@pairtty/store/prune/prune.model";
import { listDocs, loadDoc, newDocId, saveDoc } from "@pairtty/store/doc/doc.repository";
import { liveViewers } from "@pairtty/store/viewers.repository";
import { parseDocId } from "@pairtty/store/doc/doc.model";
import type { Session } from "@pairtty/store/session/session.model";
import type { Doc } from "@pairtty/store/doc/doc.model";
import type { Config } from "../config/config.model.ts";
import { openViewer } from "../panes/panes.repository.ts";
import type { Replaced, Shown, Viewer } from "./show.model.ts";
import { dailyPruneOff, spawnPrune } from "./show.repository.ts";

export function docToReplace(ch: Session, raw: string): { doc: Doc } | { error: string } {
  const p = parseDocId(raw);
  if ("error" in p) return p;
  const doc = loadDoc(ch, p.id);
  return doc && doc.id === p.id ? { doc } : { error: `no doc ${p.id} in session ${ch.name}` };
}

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

function where(ch: Session): Viewer {
  const shown = new Set(liveViewers().map((v) => v.session));
  if (shown.has(ch.name)) return "here";
  return shown.size ? { other: [...shown].sort() } : "none";
}

function pruneDaily(ch: Session, config: Config) {
  if (!config.store.dailyPrune || dailyPruneOff() || !claimDailyPrune()) return;
  spawnPrune(formatDuration(config.store.olderThanMs), ch.name);
}
