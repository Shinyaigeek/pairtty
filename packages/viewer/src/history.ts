import type { Doc } from "@pairtty/store/types";
import type { DocSummary } from "./state.ts";

/** What the history list shows for a doc: its title (or the first string literal in its source) and when it was drawn. */
export function summarize(doc: Doc): DocSummary {
  const literal = /"((?:[^"\\]|\\.)*)"/.exec(doc.source)?.[1];
  return { title: doc.title || literal || "untitled", createdAt: doc.createdAt };
}
