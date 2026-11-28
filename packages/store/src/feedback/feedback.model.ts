import type { DocId, StatementId } from "../doc/doc.model.ts";

export type Feedback = (
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "choice"; value: string[]; at: string }
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "comment"; text: string; at: string }
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "input"; text: string; at: string }
  | { docId: DocId; kind: "ask"; text: string; at: string }
) & { title?: string };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type FeedbackDraft = DistributiveOmit<Feedback, "at">;
