import { action, defineComponent, reactive } from "@openuidev/react-lang";
import { Box } from "ink";
import { z } from "zod";
import { Hit, useRenderOpts, useWidth, WithWidth } from "../context.view.tsx";
import { Para } from "../ink/inline.view.tsx";
import { pairtty, type FieldState, type Interactive, type Step as InteractiveStep } from "../library.model.ts";
import type { StatementId } from "@pairtty/store/doc/doc.model";

export type ChoiceState = { cursor: number; selected: number[]; other: string; sent: string[] | null };

type Props = Record<string, unknown>;
type Step = InteractiveStep<ChoiceState>;

const options = (p: Props) => p.options as string[];
const otherRow = (p: Props) => options(p).length;
const rows = (p: Props) => otherRow(p) + (p.other ? 1 : 0);
const closing = (typed: string | null) => (typed === null ? undefined : ("close" as const));

const picks = (props: Props, s: ChoiceState, open: boolean): number[] => (props.multi || !open ? s.selected : []);

// A plan with no @ToAssistant step tells the agent nothing, so there is nothing to confirm with Send: the pick is the answer.
const appliesOnPick = (p: Props): boolean => {
  const steps = (p.action as { steps?: { type: string }[] } | undefined)?.steps;
  return !p.other && !!steps && !steps.some((step) => step.type === "continue_conversation");
};

const pick = (props: Props, s: ChoiceState, i: number, typed: string | null): Step => {
  const on = picks(props, s, typed !== null).includes(i);
  const now = appliesOnPick(props);
  const answered = (selected: number[]): Step => ({
    state: { ...s, cursor: i, selected },
    emit: { kind: "choice", value: selected.map((x) => options(props)[x]!) },
  });
  if (props.multi) {
    const selected = on ? s.selected.filter((x) => x !== i) : [...s.selected, i].sort((a, b) => a - b);
    return now ? answered(selected) : { state: { ...s, cursor: i, selected } };
  }
  if (now) return on ? { state: { ...s, cursor: i } } : answered([i]);
  return { state: { ...s, cursor: i, selected: on ? [] : [i], other: "" }, field: closing(typed) };
};

const typeOther = (props: Props, s: ChoiceState): Step => ({ state: { ...s, cursor: otherRow(props) }, field: { open: s.other } });

const send = (props: Props, s: ChoiceState, typed: string | null): Step => {
  const label = (i: number) => options(props)[i]!;
  const text = typed ?? s.other;
  // A typed copy of a picked option would reach the agent twice.
  const other = props.multi && s.selected.some((i) => label(i) === text) ? "" : text;
  const fieldIsAnswer = !props.multi && typed !== null;
  const listed = picks(props, s, typed !== null);
  const underCursor = !listed.length && !other && !fieldIsAnswer && s.cursor !== otherRow(props);
  const picked = underCursor ? [s.cursor] : listed;
  const value = [...picked.map(label), ...(other ? [other] : [])];
  if (!value.length) return null;
  return { state: { ...s, selected: picked, other, sent: value }, emit: { kind: "choice", value }, field: closing(typed) };
};

const boundPicks = (p: Props): number[] => {
  const bound = [p.value ?? []].flat();
  return options(p).flatMap((o, i) => (bound.includes(o) ? [i] : []));
};

const choiceKeys: Interactive<ChoiceState> = {
  init: (p) => {
    const selected = boundPicks(p);
    return { cursor: selected[0] ?? 0, selected, other: "", sent: null };
  },
  hint: "↑↓ space Enter",
  key(props, s, key, typed) {
    const n = rows(props);
    const onOther = s.cursor === otherRow(props);
    switch (key.name) {
      case "up":
        return { state: { ...s, cursor: (s.cursor - 1 + n) % n } };
      case "down":
        return { state: { ...s, cursor: (s.cursor + 1) % n } };
      case "char":
        if (key.ch !== " ") return null;
        return onOther ? typeOther(props, s) : pick(props, s, s.cursor, typed);
      case "enter":
        if (appliesOnPick(props)) return pick(props, s, s.cursor, typed);
        return onOther ? typeOther(props, s) : send(props, s, typed);
      default:
        return null;
    }
  },
  click(props, s, action, typed) {
    if (action === "send") return send(props, s, typed);
    if (action === "other") return typeOther(props, s);
    const i = Number(/^option:(\d+)$/.exec(action)?.[1] ?? NaN);
    if (!(i >= 0 && i < options(props).length)) return null;
    const on = picks(props, s, typed !== null).includes(i);
    return on && !props.multi ? { state: { ...s, cursor: i } } : pick(props, s, i, typed);
  },
  field: (p) => ({ placeholder: p.other as string }),
};

const BUTTON = { fg: "accent", bold: true };
const SEND_W = 6;

export const Choice = pairtty(
  defineComponent({
    name: "Choice",
    description:
      "Question the user answers in the viewer by clicking options and Send (or Tab, arrows, space, Enter). The answer arrives as choice feedback with this statement's name; text typed into the other option arrives in its `value` list as typed. Give it its own statement.",
    props: z.object({
      question: z.string().describe("what you are asking the user"),
      options: z.array(z.string()).min(1).describe("answers to pick from"),
      multi: z.boolean().optional().describe("allow several answers (default false)"),
      other: z.string().min(1).optional().describe('label of a last option the user answers by typing, e.g. "something else"'),
      value: reactive(z.string().or(z.array(z.string())).optional().describe("takes the answer on Send: the option picked, or the list when multi")),
      action: action()
        .optional()
        .describe(
          "runs on Send instead of sending you the answer; only its @ToAssistant steps reach you. With no @ToAssistant step and no other option, it runs as soon as an option is picked and no Send is drawn",
        ),
    }),
    component: function Choice({ props, statementId }) {
      const { local, typing } = useRenderOpts();
      const width = useWidth();
      const id = statementId as StatementId | undefined;
      const s = (id && (local(id) as ChoiceState | undefined)) || choiceKeys.init(props);
      const open = !!id && typing(id);
      const otherOn = s.other !== "" || open;
      const listed = picks(props, s, open);
      const row = (i: number, text: string, on: boolean, action: string, style = {}) => {
        const box = props.multi ? (on ? "[x] " : "[ ] ") : on ? "(•) " : "( ) ";
        const cursor = { text: i === s.cursor ? "› " : "  ", fg: "accent", bold: true };
        return (
          <Hit key={i} id={id} action={action}>
            <Para text={text} style={on ? { bold: true } : style} prefix={[cursor, { text: box, fg: on ? "accent" : "muted" }]} indent={[{ text: "      " }]} />
          </Hit>
        );
      };
      return (
        <Box flexDirection="column">
          <Para text={props.question} style={{ bold: true }} prefix={[{ text: "? ", fg: "accent", bold: true }]} indent={[{ text: "  " }]} />
          {props.options.map((o, i) => row(i, o, listed.includes(i), `option:${i}`))}
          {props.other && row(props.options.length, s.other || props.other, otherOn, "other", { fg: "muted" })}
          {!appliesOnPick(props) && (
            <Box gap={2}>
              <Hit id={id} action="send">
                <WithWidth width={SEND_W}>
                  <Para text="[Send]" style={BUTTON} />
                </WithWidth>
              </Hit>
              <WithWidth width={Math.max(1, width - SEND_W - 2)}>
                {s.sent ? (
                  <Para text={`✓ ${props.action ? "picked" : "sent"}: ${s.sent.join(", ")}`} style={{ fg: "green" }} />
                ) : (
                  <Para text={props.multi ? "click to toggle" : "click to pick"} style={{ fg: "muted", dim: true }} />
                )}
              </WithWidth>
            </Box>
          )}
        </Box>
      );
    },
  }),
  {
    group: "interactive",
    interactive: choiceKeys,
    example: `root = Choice("Which layout should I build?", ["Sidebar", "Tabs", "Single page"], null, "something else")`,
  },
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
      value: reactive(z.string().optional().describe("takes the typed text on Send")),
      action: action()
        .optional()
        .describe(
          "runs on Send instead of sending you the answer; only its @ToAssistant steps reach you. With no @ToAssistant step and no other option, it runs as soon as an option is picked and no Send is drawn",
        ),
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
              <Para text={`✓ ${props.action ? "entered" : "sent"}: ${sent.replace(/\n/g, " ⏎ ")}`} style={{ fg: "green" }} indent={[{ text: "  " }]} />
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
