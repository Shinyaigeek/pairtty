export type DocId = string & { __brand: "DocId" };
export type StatementId = string & { __brand: "StatementId" };

export type Doc = {
  id: DocId;
  session: string;
  title?: string;
  source: string;
  baseDir: string;
  createdAt: string;
};

// `statement` and `title` let an agent whose context lost the doc still tell what an item is about. Lines from an older pairtty lack them.
export type Feedback = (
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "choice"; value: string[]; at: string }
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "comment"; text: string; at: string }
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "input"; text: string; at: string }
  | { docId: DocId; kind: "ask"; text: string; at: string }
) & { title?: string };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type FeedbackDraft = DistributiveOmit<Feedback, "at">;
