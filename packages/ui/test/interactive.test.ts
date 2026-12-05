import { describe, expect, test } from "bun:test";
import { Choice, Input, type ChoiceState } from "../src/components/interactive.view.tsx";
import type { Interactive, Key } from "../src/library.model.ts";
import { plainRender } from "./helpers.ts";

const keys = Choice.interactive as Interactive<ChoiceState>;
const single = { question: "Q?", options: ["A", "B", "C"] };
const multi = { ...single, multi: true };
const withOther = { ...single, other: "something else" };
const fresh = (props: Record<string, unknown>) => keys.init(props);
const at = (cursor: number, rest: Partial<ChoiceState> = {}): ChoiceState => ({ cursor, selected: [], other: "", sent: null, ...rest });
const space: Key = { name: "char", ch: " " };

describe("Choice keys", () => {
  test("up and down wrap around the options, and the other row counts as one", () => {
    expect(keys.key(single, at(0), { name: "up" }, null)!.state.cursor).toBe(2);
    expect(keys.key(single, at(2), { name: "down" }, null)!.state.cursor).toBe(0);
    expect(keys.key(withOther, at(2), { name: "down" }, null)!.state.cursor).toBe(3);
    expect(keys.key(withOther, at(3), { name: "down" }, null)!.state.cursor).toBe(0);
  });

  test("keys the Choice does not use go back to the viewer", () => {
    expect(keys.key(single, fresh(single), { name: "char", ch: "x" }, null)).toBeNull();
    expect(keys.key(single, fresh(single), { name: "left" }, null)).toBeNull();
  });

  test("space picks one option in a single Choice, and again unpicks it", () => {
    const picked = keys.key(single, at(1), space, null)!;
    expect(picked).toEqual({ state: at(1, { selected: [1] }), field: undefined });
    expect(keys.key(single, picked.state, space, null)!.state.selected).toEqual([]);
  });

  test("space toggles each option in a multi Choice and keeps them in order", () => {
    let s = at(2);
    s = keys.key(multi, s, space, null)!.state;
    s = keys.key(multi, { ...s, cursor: 0 }, space, null)!.state;
    expect(s.selected).toEqual([0, 2]);
    expect(keys.key(multi, { ...s, cursor: 2 }, space, null)!.state.selected).toEqual([0]);
  });

  test("picking an option while the other field is open closes the field and clears its text", () => {
    expect(keys.key(withOther, at(0, { other: "typed" }), space, "typed")).toEqual({ state: at(0, { selected: [0] }), field: "close" });
  });

  test("space and Enter on the other row open its field with the text so far", () => {
    expect(keys.key(withOther, at(3, { other: "draft" }), space, null)).toEqual({ state: at(3, { other: "draft" }), field: { open: "draft" } });
    expect(keys.key(withOther, at(3), { name: "enter" }, null)).toEqual({ state: at(3), field: { open: "" } });
  });

  test("Enter with nothing picked sends the option under the cursor", () => {
    expect(keys.key(single, at(1), { name: "enter" }, null)).toEqual({
      state: at(1, { selected: [1], sent: ["B"] }),
      emit: { kind: "choice", value: ["B"] },
      field: undefined,
    });
  });

  test("Enter sends every picked option of a multi Choice, then the typed text", () => {
    const props = { ...multi, other: "else" };
    const step = keys.key(props, at(0, { selected: [0, 2], other: "D" }), { name: "enter" }, null)!;
    expect(step.emit).toEqual({ kind: "choice", value: ["A", "C", "D"] });
  });
});

describe("Choice clicks", () => {
  test("a click on an option picks it, and a click on the picked option only moves the cursor", () => {
    expect(keys.click(single, at(0), "option:2", null)!.state).toEqual(at(2, { selected: [2] }));
    expect(keys.click(single, at(0, { selected: [2] }), "option:2", null)).toEqual({ state: at(2, { selected: [2] }) });
    expect(keys.click(multi, at(0, { selected: [2] }), "option:2", null)!.state.selected).toEqual([]);
  });

  test("a click on an action the Choice does not have, or an option it does not list, does nothing", () => {
    expect(keys.click(single, at(0), "option:3", null)).toBeNull();
    expect(keys.click(single, at(0), "edit", null)).toBeNull();
  });

  test("a click on the other row opens its field", () => {
    expect(keys.click(withOther, at(0, { other: "x" }), "other", null)).toEqual({ state: at(3, { other: "x" }), field: { open: "x" } });
  });

  test("Send with the field open sends the typed text alone in a single Choice and closes the field", () => {
    expect(keys.click(withOther, at(3, { selected: [1] }), "send", "my own")).toEqual({
      state: at(3, { selected: [], other: "my own", sent: ["my own"] }),
      emit: { kind: "choice", value: ["my own"] },
      field: "close",
    });
  });

  test("text typed into a multi Choice that repeats a picked option is sent once", () => {
    const props = { ...multi, other: "else" };
    expect(keys.click(props, at(3, { selected: [1] }), "send", "B")!.emit).toEqual({ kind: "choice", value: ["B"] });
  });

  test("Send with nothing picked, nothing typed and the cursor on the other row sends nothing", () => {
    expect(keys.click(withOther, at(3), "send", null)).toBeNull();
  });

  test("the other field's placeholder is the other option's label", () => {
    expect(keys.field!(withOther)).toEqual({ placeholder: "something else" });
  });
});

describe("Choice and Input draw their state", () => {
  const src = `root = Stack([p])\np = Choice("Pick", ["A", "B"], true, "else")`;

  test("with no state, nothing is picked and the hint says to toggle", () => {
    expect(plainRender(src, 40)).toBe(["? Pick", "› [ ] A", "  [ ] B", "  [ ] else", "[Send]  click to toggle"].join("\n"));
  });

  test("the viewer's state picks boxes, shows the typed text and what was sent", () => {
    const state = at(2, { selected: [1], other: "mine", sent: ["B", "mine"] });
    const out = plainRender(src, 40, { local: (id) => (id === "p" ? state : undefined) });
    expect(out).toBe(["? Pick", "  [ ] A", "  [x] B", "› [x] mine", "[Send]  ✓ sent: B, mine"].join("\n"));
  });

  test("an open field marks the other row picked and hides the single pick", () => {
    const one = `root = Stack([p])\np = Choice("Pick", ["A", "B"], null, "else")`;
    const out = plainRender(one, 40, { local: () => at(2, { selected: [0] }), typing: (id) => id === "p" });
    expect(out).toBe(["? Pick", "  ( ) A", "  ( ) B", "› (•) else", "[Send]  click to pick"].join("\n"));
  });

  test("an Input shows what was sent, line breaks as ⏎, and nothing before", () => {
    const one = `root = Stack([q])\nq = Input("Name?", "e.g. x", true)`;
    expect(plainRender(one, 40)).toBe("? Name?");
    expect(plainRender(one, 40, { local: () => ({ sent: "a\nb" }) })).toBe("? Name?\n✓ sent: a ⏎ b");
  });

  test("an Input's field carries its placeholder and whether it takes line breaks", () => {
    expect(Input.field!({ question: "q", placeholder: "p", multiline: true })).toEqual({ placeholder: "p", multiline: true });
    expect(Input.field!({ question: "q" })).toEqual({ placeholder: undefined, multiline: false });
  });
});
