import { validName } from "../session/session.model.ts";

export type DocId = string & { __brand: "DocId" };
export type StatementId = string & { __brand: "StatementId" };

export type Doc = {
  id: DocId;
  session: string;
  title?: string;
  source: string;
  baseDir: string;
  createdAt: string;
  streaming?: true;
};

const MAX_DOC_ID = 64;

export function parseDocId(raw: string): { id: DocId } | { error: string } {
  if (!raw) return { error: "the doc id is empty" };
  if (raw.length > MAX_DOC_ID) return { error: `the doc id is ${raw.length} characters long; doc ids are at most ${MAX_DOC_ID}` };
  return validName(raw) ? { id: raw as DocId } : { error: `${raw} is not a doc id (letters, digits, . _ - only)` };
}
