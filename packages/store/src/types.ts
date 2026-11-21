export type DocId = string & { __brand: "DocId" };
/** An OpenUI Lang statement name, e.g. `pick_db`. Feedback refers to blocks by it. */
export type StatementId = string & { __brand: "StatementId" };

export type Doc = {
  id: DocId;
  session: string;
  title?: string;
  /** OpenUI Lang source, validated before it was stored. The viewer renders it with react-lang. */
  source: string;
  /** Directory relative Image paths resolve against. */
  baseDir: string;
  createdAt: string;
};

/**
 * `statement` (the statement's source as written in the doc) and `title` (the doc's) let an agent whose
 * context lost the doc still tell what an item is about. The viewer fills them; older lines lack them.
 */
export type Feedback = (
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "choice"; value: string[]; at: string }
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "comment"; text: string; at: string }
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "input"; text: string; at: string }
  | { docId: DocId; kind: "ask"; text: string; at: string }
) & { title?: string };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** Feedback before the shell stamps it with a time. */
export type FeedbackDraft = DistributiveOmit<Feedback, "at">;
