import { defineComponent } from "@openuidev/react-lang";
import { Box } from "ink";
import { z } from "zod";
import { Hit, useRenderOpts, useWidth, WithWidth } from "../context.tsx";
import { Para } from "../ink/inline.tsx";
import { pairtty, type FieldState, type Interactive } from "../library.ts";
import type { StatementId } from "@pairtty/store/types";

export type ChoiceState = { cursor: number; selected: number[]; sent: string[] | null };

const options = (p: Record<string, unknown>) => p.options as string[];

const pick = (props: Record<string, unknown>, s: ChoiceState, i: number): ChoiceState => {
  const on = s.selected.includes(i);
  const selected = props.multi ? (on ? s.selected.filter((x) => x !== i) : [...s.selected, i].sort((a, b) => a - b)) : on ? [] : [i];
  return { ...s, cursor: i, selected };
};

const send = (props: Record<string, unknown>, s: ChoiceState) => {
  const picked = s.selected.length ? s.selected : [s.cursor];
  const value = picked.map((i) => options(props)[i]!);
  return { state: { ...s, selected: picked, sent: value }, emit: { kind: "choice" as const, value } };
};

const choiceKeys: Interactive<ChoiceState> = {
  init: () => ({ cursor: 0, selected: [], sent: null }),
  hint: "↑↓ space Enter",
  key(props, s, key) {
    const n = options(props).length;
    switch (key.name) {
      case "up":
        return { state: { ...s, cursor: (s.cursor - 1 + n) % n } };
      case "down":
        return { state: { ...s, cursor: (s.cursor + 1) % n } };
      case "char":
        return key.ch === " " ? { state: pick(props, s, s.cursor) } : null;
      case "enter":
        return send(props, s);
      default:
        return null;
    }
  },
  click(props, s, action) {
    if (action === "send") return send(props, s);
    const i = Number(/^option:(\d+)$/.exec(action)?.[1] ?? NaN);
    if (!(i >= 0 && i < options(props).length)) return null;
    // A click on an already-picked single answer keeps it picked; only multi toggles off.
    return { state: !props.multi && s.selected.includes(i) ? { ...s, cursor: i } : pick(props, s, i) };
  },
};

const BUTTON = { fg: "accent", bold: true };
const SEND_W = 6;

export const Choice = pairtty(
  defineComponent({
    name: "Choice",
    description:
      "Question the user answers in the viewer by clicking options and Send (or Tab, arrows, space, Enter). The answer arrives as choice feedback with this statement's name. Give it its own statement.",
    props: z.object({
      question: z.string().describe("what you are asking the user"),
      options: z.array(z.string()).min(1).describe("answers to pick from"),
      multi: z.boolean().optional().describe("allow several answers (default false)"),
    }),
    component: function Choice({ props, statementId }) {
      const { local } = useRenderOpts();
      const width = useWidth();
      const id = statementId as StatementId | undefined;
      const s = (id && (local(id) as ChoiceState | undefined)) || choiceKeys.init(props);
      return (
        <Box flexDirection="column">
          <Para text={props.question} style={{ bold: true }} prefix={[{ text: "? ", fg: "accent", bold: true }]} indent={[{ text: "  " }]} />
          {props.options.map((o, i) => {
            const on = s.selected.includes(i);
            const box = props.multi ? (on ? "[x] " : "[ ] ") : on ? "(•) " : "( ) ";
            const cursor = { text: i === s.cursor ? "› " : "  ", fg: "accent", bold: true };
            return (
              <Hit key={i} id={id} action={`option:${i}`}>
                <Para text={o} style={on ? { bold: true } : {}} prefix={[cursor, { text: box, fg: on ? "accent" : "muted" }]} indent={[{ text: "      " }]} />
              </Hit>
            );
          })}
          <Box gap={2}>
            <Hit id={id} action="send">
              <WithWidth width={SEND_W}>
                <Para text="[Send]" style={BUTTON} />
              </WithWidth>
            </Hit>
            <WithWidth width={Math.max(1, width - SEND_W - 2)}>
              {s.sent ? (
                <Para text={`✓ sent: ${s.sent.join(", ")}`} style={{ fg: "green" }} />
              ) : (
                <Para text={props.multi ? "click to toggle" : "click to pick"} style={{ fg: "muted", dim: true }} />
              )}
            </WithWidth>
          </Box>
        </Box>
      );
    },
  }),
  { group: "interactive", interactive: choiceKeys, example: `root = Choice("Which layout should I build?", ["Sidebar", "Tabs", "Single page"])` },
);

export const Input = pairtty(
  defineComponent({
    name: "Input",
    description:
      "A free-text answer the user types in the viewer, in a field drawn under the question. The answer arrives as input feedback with this statement's name. Use it when the answer is not one of a few options.",
    props: z.object({
      question: z.string().describe("what you are asking the user"),
      placeholder: z.string().optional().describe("hint shown in the empty field"),
      multiline: z.boolean().optional().describe("allow line breaks (Ctrl-J or paste); default false"),
    }),
    component: function Input({ props, statementId }) {
      const { local } = useRenderOpts();
      const id = statementId as StatementId | undefined;
      const sent = ((id && (local(id) as FieldState | undefined)) || { sent: null }).sent;
      return (
        <Box flexDirection="column">
          <Para text={props.question} style={{ bold: true }} prefix={[{ text: "? ", fg: "accent", bold: true }]} indent={[{ text: "  " }]} />
          {sent !== null && (
            <Hit id={id} action="edit">
              <Para text={`✓ sent: ${sent.replace(/\n/g, " ⏎ ")}`} style={{ fg: "green" }} indent={[{ text: "  " }]} />
            </Hit>
          )}
        </Box>
      );
    },
  }),
  {
    group: "interactive",
    field: (p) => ({ placeholder: p.placeholder as string | undefined, multiline: p.multiline === true }),
    example: `root = Input("What should the release be called?", "e.g. 2026.11 autumn")`,
  },
);
