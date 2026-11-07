export type DocId = string & { __brand: "DocId" };
/** An OpenUI Lang statement name, e.g. `pick_db`. Feedback refers to blocks by it. */
export type StatementId = string & { __brand: "StatementId" };

export type Doc = {
  id: DocId;
  channel: string;
  title?: string;
  /** OpenUI Lang source, validated before it was stored. The viewer renders it with react-lang. */
  source: string;
  /** Directory relative Image paths resolve against. */
  baseDir: string;
  createdAt: string;
};

export type Feedback =
  | { docId: DocId; statementId: StatementId; kind: "choice"; value: string[]; at: string }
  | { docId: DocId; statementId: StatementId; kind: "comment"; text: string; at: string }
  | { docId: DocId; statementId: StatementId; kind: "input"; text: string; at: string }
  | { docId: DocId; kind: "ask"; text: string; at: string };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** Feedback before the shell stamps it with a time. */
export type FeedbackDraft = DistributiveOmit<Feedback, "at">;
