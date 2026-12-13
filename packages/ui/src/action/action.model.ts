/** The doc's `$` variables, by name with the `$`. */
export type Vars = Record<string, unknown>;

/** A Choice answers with the options picked, as a list when it is multi. */
export type Answer = string | string[];

/** One `continue_conversation` event. `message` and `context` are set only by a `@ToAssistant` step. */
export type Sent = { message?: string; context?: unknown };

export type Outcome = {
  vars: Vars;
  sent: Sent[];
  urls: string[];
  /** What of the plan did not happen: a `@Run`, which needs a tool, or an error. */
  problem: string | null;
};

export const answerText = (a: Answer) => (typeof a === "string" ? a : a.join(", "));
