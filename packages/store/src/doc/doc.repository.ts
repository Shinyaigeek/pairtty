import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, gone } from "../home.repository.ts";
import type { Meta, Session } from "../session/session.model.ts";
import type { Doc, DocId } from "./doc.model.ts";

let seq = 0;
// The fixed-width counter makes ids one process makes within a millisecond sort in the order it made them; two processes in one millisecond sort at random (formal/decisions/0007).
export function newDocId(): DocId {
  const ts = Date.now().toString(36).padStart(9, "0");
  return `${ts}-${(seq++).toString(36).padStart(6, "0")}${Math.random().toString(36).slice(2, 6)}` as DocId;
}

// Starts over when a prune or a clear removed docs/ or a tmp under it (formal/decisions/0003, 0007).
export function saveDoc(ch: Session, doc: Doc) {
  const meta: Meta = { cwd: process.cwd() };
  for (;;) {
    mkdirSync(ch.docs, { recursive: true });
    try {
      atomicWrite(ch.meta, JSON.stringify(meta));
      atomicWrite(join(ch.docs, `${doc.id}.json`), JSON.stringify(doc));
      return;
    } catch (e) {
      if (!gone(e)) throw e;
    }
  }
}

export function listDocs(ch: Session): DocId[] {
  if (!existsSync(ch.docs)) return [];
  return readdirSync(ch.docs)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5) as DocId)
    .sort();
}

export function loadDoc(ch: Session, id: DocId): Doc | null {
  try {
    const doc = JSON.parse(readFileSync(join(ch.docs, `${id}.json`), "utf8"));
    return typeof doc?.id === "string" &&
      typeof doc.source === "string" &&
      typeof doc.baseDir === "string" &&
      typeof doc.createdAt === "string" &&
      (doc.title === undefined || typeof doc.title === "string") &&
      (doc.streaming === undefined || doc.streaming === true)
      ? (doc as Doc)
      : null;
  } catch {
    return null;
  }
}
