import type { Answer, Outcome, Vars } from "@pairtty/ui/action/action.model";
import type { CellPx, ImageFiles } from "@pairtty/ui/render/render.model";
import type { Doc, DocId, StatementId } from "@pairtty/store/doc/doc.model";
import type { FeedbackDraft } from "@pairtty/store/feedback/feedback.model";
import type { SessionInfo } from "@pairtty/store/session/session.model";
import type { Editor } from "../editor.model.ts";
import type { Input } from "../keys.model.ts";

export type Target = { kind: "comment"; id: StatementId } | { kind: "ask" } | { kind: "input"; id: StatementId };
export type FieldKey = string & { __brand: "FieldKey" };
export const fieldKey = (t: Target) => (t.kind === "ask" ? "ask" : `${t.kind}:${t.id}`) as FieldKey;
export type Draft = { target: Target; editor: Editor };

export type Point = { row: number; col: number };
export type Selection = { anchor: Point; head: Point; live: boolean };

export type Mode = { kind: "idle" } | { kind: "history"; cursor: number; top: number } | { kind: "search"; editor: Editor; typing: boolean; at: number };

export type DocSummary = { title: string; createdAt: string };

export type State = {
  ids: DocId[];
  index: number;
  doc: Doc | null;
  follow: boolean;
  cols: number;
  rows: number;
  scroll: number;
  focus: StatementId | null;
  hover: StatementId | null;
  drafts: Record<FieldKey, Draft>;
  draftsOfLeftDocs: Record<DocId, Record<FieldKey, Draft>>;
  draftDocOfSession: Record<string, DocId>;
  active: FieldKey | null;
  local: Record<string, unknown>;
  vars: Vars;
  commented: StatementId[];
  notice: string | null;
  images: CellPx | false;
  files: ImageFiles;
  session: string;
  pinned: boolean;
  sessions: SessionInfo[];
  seen: Record<string, DocId | null> | null;
  selection: Selection | null;
  mode: Mode;
  summaries: Record<DocId, DocSummary>;
};

export type Answered = Extract<FeedbackDraft, { kind: "choice" | "input" }>;

/** An answer to run through OpenUI's runtime. `acts` is set when the statement has an action or a bound `$variable`; without either the feedback is the plain answer. */
export type Act = { type: "act"; docId: DocId; source: string; statementId: StatementId; answer: Answer; vars: Vars; acts: boolean; feedback: Answered };

export type Event =
  | { type: "docs"; ids: DocId[] }
  | { type: "sessions"; list: SessionInfo[] }
  | { type: "loaded"; doc: Doc }
  | { type: "summaries"; docs: Doc[] }
  | { type: "resize"; cols: number; rows: number }
  | { type: "acted"; act: Act; outcome: Outcome }
  | Input;

export type Effect =
  | { type: "load"; id: DocId }
  | { type: "switch"; session: string }
  | { type: "emit"; feedback: FeedbackDraft }
  | Act
  | { type: "copy"; text: string }
  | { type: "summarize"; ids: DocId[] }
  | { type: "quit" };

export function initial(opts: { cols: number; rows: number; images: CellPx | false; files: ImageFiles; session: string; pinned: boolean }): State {
  return {
    ids: [],
    index: -1,
    doc: null,
    follow: true,
    scroll: 0,
    focus: null,
    hover: null,
    drafts: {},
    draftsOfLeftDocs: {},
    draftDocOfSession: {},
    active: null,
    local: {},
    vars: {},
    commented: [],
    notice: null,
    sessions: [],
    seen: null,
    selection: null,
    mode: { kind: "idle" },
    summaries: {},
    ...opts,
  };
}
