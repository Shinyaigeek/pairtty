import type { DefinedComponent } from "@openuidev/react-lang";
import type { z } from "zod";

export type Key =
  | { name: "up" | "down" | "left" | "right" | "pageup" | "pagedown" | "home" | "end" | "delete" }
  | { name: "tab" | "backtab" | "enter" | "newline" | "backspace" | "escape" }
  | { name: "ctrl-a" | "ctrl-c" | "ctrl-e" | "ctrl-k" | "ctrl-u" | "ctrl-w" }
  | { name: "char"; ch: string };

export type Emit = { kind: "choice"; value: string[] };

/** `field` opens the component's own text field with `open` as its text when it has none yet, or closes it. */
export type Step<S> = { state: S; emit?: Emit; field?: { open: string } | "close" } | null;

/**
 * Key and click handling for an interactive statement. Returning null lets the viewer handle the event.
 * `typed` is the trimmed text of the component's own field while it is open, else null.
 */
export type Interactive<S> = {
  init(props: Record<string, unknown>): S;
  key(props: Record<string, unknown>, state: S, key: Key, typed: string | null): Step<S>;
  /** A click on a `<Hit action>` the component drew. The field's Send and Enter arrive as the action `send`. */
  click(props: Record<string, unknown>, state: S, action: string, typed: string | null): Step<S>;
  hint: string;
  /** A one-line text field the component opens on demand through `Step.field`, drawn under the statement. */
  field?(props: Record<string, unknown>): { placeholder?: string };
};

/** A free-text field the viewer edits in place under the statement. Its local state is `FieldState`. */
export type Field = (props: Record<string, unknown>) => { placeholder?: string; multiline: boolean };
export type FieldState = { sent: string | null };

/** What pairtty needs beyond react-lang's definition: where the guide lists it and how tests exercise it. */
export type Meta<P> = {
  group: string;
  /** An OpenUI Lang program using the component. The guide shows it and the tests render it at 40/80/160. */
  example: string;
  /** Pure layout containers are skipped by Tab focus. */
  focusable?: false;
  interactive?: Interactive<any>;
  field?: Field;
  /** Checks lang-core's JSON-schema validation cannot express (files exist, ids refer to declared nodes). */
  check?(props: P, ctx: { baseDir: string }): string | undefined;
};

export type PairttyComponent = DefinedComponent<any> & Meta<any>;

/** Attach pairtty metadata to a react-lang `defineComponent` result. */
export const pairtty = <T extends z.ZodObject>(def: DefinedComponent<T>, meta: Meta<z.infer<T>>): PairttyComponent => ({ ...def, ...meta });
