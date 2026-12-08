import { expect, test } from "bun:test";
import { parseInput } from "@pairtty/viewer/keys.model";
import { initial, step, type Effect, type HostState, type Target } from "../src/host.model.ts";

const save: Target = { id: "save", kind: "button", top: 2, left: 0, bottom: 3, right: 8 };
const name: Target = { id: "name", kind: "input", value: "old", top: 0, left: 6, bottom: 1, right: 24 };
const docs: Target = { id: "docs", kind: "button", top: 2, left: 9, bottom: 3, right: 17 };

const drawn = (...targets: Target[]) => step(initial, { type: "frame", targets }).state;

function feed(state: HostState, bytes: string): { state: HostState; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const event of parseInput(bytes, true).events) {
    const next = step(state, event);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}

const press = (x: number, y: number) => `\x1b[<0;${x + 1};${y + 1}M\x1b[<0;${x + 1};${y + 1}m`;

test("a frame keeps its targets in drawn order: by row, then by column", () => {
  expect(drawn(docs, save, name).targets.map((t) => t.id)).toEqual(["name", "save", "docs"]);
});

test("Tab and Shift-Tab walk the targets in drawn order and wrap", () => {
  const s = drawn(save, name, docs);
  const focusAfter = (bytes: string) => feed(s, bytes).state.focus;
  expect(["\t", "\t\t", "\t\t\t", "\t\t\t\t"].map(focusAfter)).toEqual(["name", "save", "docs", "name"]);
  expect(["\x1b[Z", "\x1b[Z\x1b[Z"].map(focusAfter)).toEqual(["docs", "save"]);
});

test("a left press activates the button drawn in that cell, and its right edge is outside", () => {
  const s = drawn(save, name, docs);
  expect(feed(s, press(7, 2))).toMatchObject({ state: { focus: "save" }, effects: [{ kind: "activate", id: "save" }] });
  expect(feed(s, press(8, 2))).toMatchObject({ state: { focus: null }, effects: [] });
  expect(feed(s, press(9, 2)).effects).toEqual([{ kind: "activate", id: "docs" }]);
});

test("a release, a right press and a wheel turn activate nothing", () => {
  expect(feed(drawn(save), "\x1b[<0;1;3m\x1b[<2;1;3M\x1b[<64;1;3M")).toEqual({ state: drawn(save), effects: [] });
});

test("Enter activates the focused button", () => {
  expect(feed(drawn(save, name), "\t\t\r").effects).toEqual([{ kind: "activate", id: "save" }]);
  expect(feed(drawn(save, name), "\r").effects).toEqual([]);
});

test("a press on an input focuses it and commits nothing", () => {
  expect(feed(drawn(name), press(6, 0))).toMatchObject({ state: { focus: "name", drafts: {} }, effects: [] });
});

test("typing edits a draft that starts from the field's value, and Enter commits it once", () => {
  const typed = feed(drawn(name), "\t!x\x7f");
  expect(typed).toMatchObject({ state: { drafts: { name: "old!" } }, effects: [] });
  const sent = feed(typed.state, "\r\r");
  expect(sent).toMatchObject({ state: { focus: "name", drafts: {} }, effects: [{ kind: "commit", id: "name", text: "old!" }] });
});

test("Ctrl-U empties the draft, so the text typed after it replaces the value", () => {
  expect(feed(drawn(name), "\t\x15new\r").effects).toEqual([{ kind: "commit", id: "name", text: "new" }]);
  expect(feed(drawn(name), "\t\x15\r").effects).toEqual([{ kind: "commit", id: "name", text: "" }]);
});

test("Backspace removes one character, also a wide one or one outside the BMP", () => {
  expect(feed(drawn(name), "\t\x15東京😀\x7f").state.drafts).toEqual({ name: "東京" });
});

test("a paste goes into the draft with its line breaks as spaces, and commits nothing", () => {
  expect(feed(drawn(name), "\t\x15\x1b[200~a\r\nb\x1b[201~")).toMatchObject({ state: { drafts: { name: "a b" } }, effects: [] });
});

test("Escape drops the draft, and Enter then has nothing to commit", () => {
  expect(feed(drawn(name), "\tx\x1b\r")).toMatchObject({ state: { focus: "name", drafts: {} }, effects: [] });
});

test("keys typed with no input focused are dropped", () => {
  expect(feed(drawn(save, name), "abc")).toEqual({ state: drawn(save, name), effects: [] });
  expect(feed(drawn(save, name), "\t\tabc").state.drafts).toEqual({});
});

test("a draft survives a move of focus and is shown again on return", () => {
  expect(feed(drawn(save, name), "\tx\t\x1b[Zy\r").effects).toEqual([{ kind: "commit", id: "name", text: "oldxy" }]);
});

test("a frame without the focused target drops its focus and its draft", () => {
  const typed = feed(drawn(save, name), "\tx").state;
  expect(step(typed, { type: "frame", targets: [save] }).state).toEqual({ focus: null, drafts: {}, targets: [save] });
});
