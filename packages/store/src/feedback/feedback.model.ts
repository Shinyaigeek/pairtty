import type { DocId, StatementId } from "../doc/doc.model.ts";

/** What an OpenUI action adds to an answer: a `@ToAssistant` step's message and context, and the doc's `$` variables after the plan ran. */
export type Acted = { message?: string; context?: unknown; state?: Record<string, unknown> };

export type Feedback = (
  | ({ docId: DocId; statementId: StatementId; statement?: string; kind: "choice"; value: string[]; at: string } & Acted)
  | { docId: DocId; statementId: StatementId; statement?: string; kind: "comment"; text: string; at: string }
  | ({ docId: DocId; statementId: StatementId; statement?: string; kind: "input"; text: string; at: string } & Acted)
  | { docId: DocId; kind: "ask"; text: string; at: string }
) & { title?: string };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type FeedbackDraft = DistributiveOmit<Feedback, "at">;
