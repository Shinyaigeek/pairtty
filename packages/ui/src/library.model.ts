import type { DefinedComponent } from "@openuidev/react-lang";
import type { z } from "zod";
import type { ImageFiles } from "./render/render.model.ts";

export type Key =
  | { name: "up" | "down" | "left" | "right" | "pageup" | "pagedown" | "home" | "end" | "delete" }
  | { name: "tab" | "backtab" | "enter" | "newline" | "backspace" | "escape" }
  | { name: "ctrl-a" | "ctrl-c" | "ctrl-e" | "ctrl-k" | "ctrl-u" | "ctrl-w" }
  | { name: "char"; ch: string };

export type Emit = { kind: "choice"; value: string[] };

export type Step<S> = { state: S; emit?: Emit; field?: { open: string } | "close" } | null;

/** Returning null lets the viewer handle the event. `typed` is the trimmed text of the component's own field while it is open. */
export type Interactive<S> = {
  init(props: Record<string, unknown>): S;
  key(props: Record<string, unknown>, state: S, key: Key, typed: string | null): Step<S>;
  /** The field's Send and Enter arrive as the action `send`. */
  click(props: Record<string, unknown>, state: S, action: string, typed: string | null): Step<S>;
  hint: string;
  field?(props: Record<string, unknown>): { placeholder?: string };
};

export type Field = (props: Record<string, unknown>) => { placeholder?: string; multiline: boolean };
export type FieldState = { sent: string | null };

export type Meta<P> = {
  group: string;
  example: string;
  focusable?: false;
  interactive?: Interactive<any>;
  field?: Field;
  check?(props: P, ctx: { baseDir: string; files: ImageFiles }): string | undefined;
};

export type PairttyComponent = DefinedComponent<any> & Meta<any>;

export const pairtty = <T extends z.ZodObject>(def: DefinedComponent<T>, meta: Meta<z.infer<T>>): PairttyComponent => ({ ...def, ...meta });
