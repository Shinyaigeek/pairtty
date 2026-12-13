import { expect, spyOn, test } from "bun:test";
import type { Doc, DocId } from "@pairtty/store/doc/doc.model";
import { imageFiles } from "@pairtty/ui/image.repository";
import * as render from "@pairtty/ui/render/render.view";
import type { Key } from "@pairtty/ui/library.model";
import { frame, hitAt } from "../src/frame.view.ts";
import { initial, type Effect, type Event, type State } from "../src/state/state.model.ts";
import { reduce } from "../src/state/state.usecase.ts";
import { view } from "../src/doc.view.ts";
import { sent } from "./act.ts";
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
import { sliceCells, strWidth } from "@pairtty/ui/text/width.model";

const doc = (id: string, src: string): Doc => ({ id: id as DocId, session: "t", source: src, baseDir: "/", createdAt: "" });
const SRC = `root = Stack([intro, pick, notes])
intro = Text("hello")
pick = Choice("Which?", ["A", "B", "C"])
notes = List(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"])`;

function drive(s: State, events: Event[]): { state: State; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const ev of events) {
    const r = reduce(s, ev);
    s = r.state;
    effects.push(...r.effects);
  }
  return { state: s, effects };
}
const keys = (...ks: Key[]): Event[] => ks.map((key) => ({ type: "key", key }));
const ch = (c: string): Key => ({ name: "char", ch: c });

function loaded(): State {
  const s0 = initial({ cols: 60, rows: 10, images: false, files: imageFiles, session: "t", pinned: true });
  const a = reduce(s0, { type: "docs", ids: ["d1" as DocId] });
  expect(a.effects).toEqual([{ type: "load", id: "d1" as DocId }]);
  return reduce(a.state, { type: "loaded", doc: doc("d1", SRC) }).state;
}

test("new docs load automatically while following the latest", () => {
  const s = loaded();
  const r = reduce(s, { type: "docs", ids: ["d1", "d2"] as DocId[] });
  expect(r.effects).toEqual([{ type: "load", id: "d2" as DocId }]);
});

test("[ and ] move through history; a new doc while browsing history only shows a notice", () => {
  let s = drive(loaded(), [{ type: "docs", ids: ["d0", "d1"] as DocId[] }]).state;
  const back = reduce(s, { type: "key", key: ch("[") });
  expect(back.effects).toEqual([{ type: "load", id: "d0" as DocId }]);
  s = reduce(back.state, { type: "loaded", doc: doc("d0", `root = Text("old")`) }).state;
  expect(s.follow).toBe(false);
  const r = reduce(s, { type: "docs", ids: ["d0", "d1", "d2"] as DocId[] });
  expect(r.effects).toEqual([]);
  expect(stripAnsi(frame(r.state).lines.at(-1)!)).toContain("2 newer");
  expect(reduce(r.state, { type: "key", key: ch("]") }).effects).toEqual([{ type: "load", id: "d1" as DocId }]);
});

test("j/k and page keys scroll within bounds", () => {
  const s = loaded();
  const total = view(s)!.layout.lines.length;
  expect(drive(s, keys(ch("j"), ch("j"))).state.scroll).toBe(2);
  expect(drive(s, keys(ch("k"))).state.scroll).toBe(0);
  expect(drive(s, keys({ name: "pagedown" }, { name: "pagedown" }, { name: "pagedown" })).state.scroll).toBe(total - 8);
  expect(drive(s, keys(ch("G"), { name: "pageup" })).state.scroll).toBe(total - 8 - 7);
});

test("Tab skips layout containers; Choice takes arrows/space/Enter and emits feedback", async () => {
  const s = drive(loaded(), keys({ name: "tab" })).state;
  expect(s.focus).toBe("intro" as never);
  const r = drive(s, keys({ name: "tab" }, { name: "down" }, { name: "down" }, { name: "enter" }));
  expect(r.state.focus).toBe("pick" as never);
  expect(await sent(r)).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, statementId: "pick" as never, kind: "choice", value: ["C"] } }]);
});

test("c comments on the focused statement, a asks; Esc cancels", () => {
  const s = drive(loaded(), keys({ name: "tab" }, ch("c"), ch("Ａ"), ch("Ｂ"), { name: "backspace" }, ch("x"), { name: "enter" }));
  expect(s.effects).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, statementId: "intro" as never, kind: "comment", text: "Ａx" } }]);
  expect(s.state.commented).toEqual(["intro" as never]);
  const a = drive(loaded(), keys(ch("a"), ch("q"), { name: "enter" }));
  expect(a.effects).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, kind: "ask", text: "q" } }]);
  const esc = drive(loaded(), keys(ch("a"), ch("x"), { name: "escape" }, ch("q")));
  expect(esc.effects).toEqual([{ type: "quit" }]);
});

test("resize re-renders at the new width and keeps scroll in range", () => {
  const s = drive(loaded(), keys(ch("G"))).state;
  expect(s.scroll).toBeGreaterThan(0);
  const r = reduce(s, { type: "resize", cols: 120, rows: 60 }).state;
  expect(r.scroll).toBe(0);
  expect(view(r)!.layout.lines.every((l) => strWidth(stripAnsi(l)) <= 117)).toBe(true);
});

test("c with nothing focused comments on the whole doc as root", () => {
  const r = drive(loaded(), keys(ch("c"), ch("x"), { name: "enter" }));
  expect(r.effects).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, statementId: "root" as never, kind: "comment", text: "x" } }]);
});

const MOUSE_SRC = `root = Stack([intro, pick, many, ttl])
intro = Text("hello")
pick = Choice("Which?", ["A", "B", "C"])
many = Choice("Also?", ["x", "y", "z"], true)
ttl = Input("How long?", "e.g. 24h")`;

function mouseDoc(src = MOUSE_SRC, cols = 60, rows = 40): State {
  const s0 = initial({ cols, rows, images: false, files: imageFiles, session: "t", pinned: true });
  const a = reduce(s0, { type: "docs", ids: ["d0", "d1"] as DocId[] }).state;
  return reduce(a, { type: "loaded", doc: doc("d1", src) }).state;
}
const screenText = (s: State) => frame(s).lines.map((l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""));
function where(s: State, text: string, nth = 0): { x: number; y: number } {
  const lines = screenText(s);
  for (let y = 0; y < lines.length; y++) {
    let from = 0;
    for (;;) {
      const i = lines[y]!.indexOf(text, from);
      if (i < 0) break;
      if (nth-- === 0) return { x: strWidth(lines[y]!.slice(0, i)), y };
      from = i + 1;
    }
  }
  throw new Error(`"${text}" is not on screen:\n${lines.join("\n")}`);
}
const press = (p: { x: number; y: number }): Event => ({ type: "mouse", mouse: { kind: "press", button: "left", ...p } });
const move = (p: { x: number; y: number }): Event => ({ type: "mouse", mouse: { kind: "move", ...p } });
const clickOn = (s: State, text: string, nth = 0) => reduce(s, press(where(s, text, nth)));

test("the wheel scrolls three lines a notch, within bounds", () => {
  const s = loaded();
  const down = (dy: 1 | -1): Event => ({ type: "mouse", mouse: { kind: "wheel", dy, x: 5, y: 5 } });
  expect(drive(s, [down(1)]).state.scroll).toBe(3);
  expect(drive(s, [down(1), down(1), down(-1)]).state.scroll).toBe(3);
  expect(drive(s, [down(-1)]).state.scroll).toBe(0);
});

test("a click focuses the innermost block under it; a click on empty space unfocuses", () => {
  let s = clickOn(mouseDoc(), "hello").state;
  expect(s.focus).toBe("intro" as never);
  expect(screenText(s)[1]).toStartWith("▌ hello");
  s = reduce(s, press({ x: 10, y: 38 })).state;
  expect(s.focus).toBeNull();
});

test("hovering a block shows 💬 at its right edge; clicking it opens a comment box under the block", () => {
  let s = reduce(mouseDoc(), move(where(mouseDoc(), "hello"))).state;
  expect(s.hover).toBe("intro" as never);
  expect(reduce(s, move(where(s, "hello"))).state).toBe(s);
  const marker = where(s, "💬");
  expect(marker).toEqual({ x: 57, y: 1 });
  s = reduce(s, press(marker)).state;
  expect(s.active).toBe("comment:intro" as never);
  const lines = screenText(s);
  expect(lines[2]).toContain("╭─ comment on intro ─");
  expect(lines[4]).toMatch(/╰─+ \[Send\] \[Cancel\] ╯/);
  s = drive(s, keys(ch("Ｏ"), ch("Ｋ"), ch("x"))).state;
  expect(frame(s).cursor).toEqual({ row: 3, col: 2 + 2 + 5 });
  const sent = clickOn(s, "[Send]");
  expect(sent.effects).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, statementId: "intro" as never, kind: "comment", text: "ＯＫx" } }]);
  expect(screenText(sent.state).join("\n")).not.toContain("comment on intro");
  expect(sent.state.commented).toEqual(["intro" as never]);
});

test("Cancel and Esc close a comment box without sending", () => {
  const s = drive(mouseDoc(), keys({ name: "tab" }, ch("c"), ch("x"))).state;
  const r = clickOn(s, "[Cancel]");
  expect(r.effects).toEqual([]);
  expect(r.state.drafts).toEqual({});
  expect(drive(s, keys({ name: "escape" })).state.drafts).toEqual({});
});

test("clicking Choice options picks one (single) or toggles (multi); Send sends and the answer stays visible", async () => {
  let s = clickOn(mouseDoc(), "( ) B").state;
  s = clickOn(s, "( ) C").state;
  expect(s.focus).toBe("pick" as never);
  expect(screenText(s).join("\n")).toContain("(•) C");
  const one = clickOn(s, "[Send]");
  expect(await sent(one)).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, statementId: "pick" as never, kind: "choice", value: ["C"] } }]);
  expect(screenText(one.state).join("\n")).toContain("✓ sent: C");
  s = clickOn(one.state, "[ ] x").state;
  s = clickOn(s, "[ ] z").state;
  s = clickOn(s, "[x] x").state;
  s = clickOn(s, "[ ] y").state;
  const many = clickOn(s, "[Send]", 1);
  expect(await sent(many)).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, statementId: "many" as never, kind: "choice", value: ["y", "z"] } }]);
});

const OTHER_SRC = `root = Stack([one, many, tail])
one = Choice("Which?", ["A", "B"], null, "something else")
many = Choice("Also?", ["x", "y"], true, "more")
tail = Text("the tail")`;
const choice = (feedbackOf: Effect[]) => feedbackOf.flatMap((e) => (e.type === "emit" && e.feedback.kind === "choice" ? [e.feedback.value] : []));
const type = (s: State, text: string) =>
  drive(
    s,
    [...text].map((c) => ({ type: "key", key: ch(c) }) as Event),
  ).state;

test("single Choice: clicking the other option opens its field, and Enter sends the typed text; the answer reopens on click", async () => {
  let s = clickOn(mouseDoc(OTHER_SRC), "( ) something else").state;
  expect(s.active).toBe("input:one" as never);
  expect(screenText(s).join("\n")).toContain("╭─");
  expect(screenText(s).join("\n")).toContain("(•) something else");
  s = type(s, "Valkey");
  const r = reduce(s, { type: "key", key: { name: "enter" } });
  expect(await sent(r)).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, statementId: "one" as never, kind: "choice", value: ["Valkey"] } }]);
  const after = screenText(r.state).join("\n");
  expect(after).toContain("(•) Valkey");
  expect(after).toContain("✓ sent: Valkey");
  expect(after).not.toContain("╭─");
  const again = clickOn(r.state, "(•) Valkey").state;
  expect(again.drafts["input:one" as never]?.editor.text).toBe("Valkey");
});

test("single Choice: arrows onto the other option and Enter start typing; the Choice's own Send sends the text", async () => {
  let s = drive(mouseDoc(OTHER_SRC), keys({ name: "tab" }, { name: "down" }, { name: "down" })).state;
  expect(s.focus).toBe("one" as never);
  expect(s.active).toBeNull();
  s = drive(s, keys({ name: "enter" })).state;
  expect(s.active).toBe("input:one" as never);
  s = type(s, "  CockroachDB ");
  expect(choice(await sent(clickOn(s, "[Send]")))).toEqual([["CockroachDB"]]);
});

test("single Choice: picking a listed option closes the other field and drops its text", async () => {
  let s = type(clickOn(mouseDoc(OTHER_SRC), "( ) something else").state, "Valkey");
  s = clickOn(s, "( ) B").state;
  expect(s.drafts["input:one" as never]).toBeUndefined();
  expect(choice(await sent(clickOn(s, "[Send]")))).toEqual([["B"]]);
});

test("single Choice: an empty other field is not an answer, so nothing is sent", () => {
  const s = clickOn(mouseDoc(OTHER_SRC), "( ) something else").state;
  const r = reduce(s, { type: "key", key: { name: "enter" } });
  expect(r.effects).toEqual([]);
  expect(r.state.notice).toBe("nothing to send yet");
  const button = clickOn(s, "[Send]");
  expect(button.effects).toEqual([]);
  expect(button.state.notice).toBe("nothing to send yet");
  const cancelled = drive(s, keys({ name: "escape" })).state;
  expect(screenText(cancelled).join("\n")).toContain("( ) something else");
});

test("single Choice: the open other field hides the listed pick, and cancelling it brings the pick back for Send", async () => {
  const picked = clickOn(mouseDoc(OTHER_SRC), "( ) A").state;
  const typing = clickOn(picked, "( ) something else").state;
  expect(screenText(typing).join("\n")).toContain("( ) A");
  expect(clickOn(typing, "[Send]").effects).toEqual([]);
  const cancelled = drive(typing, keys({ name: "escape" })).state;
  expect(screenText(cancelled).join("\n")).toContain("(•) A");
  expect(choice(await sent(clickOn(cancelled, "[Send]")))).toEqual([["A"]]);
});

test("single Choice: clicking the pick the open other field hides picks it again and closes the field", async () => {
  const picked = clickOn(mouseDoc(OTHER_SRC), "( ) A").state;
  let s = type(clickOn(picked, "( ) something else").state, "Valkey");
  expect(screenText(s).join("\n")).toContain("( ) A");
  s = clickOn(s, "( ) A").state;
  expect(s.drafts["input:one" as never]).toBeUndefined();
  expect(screenText(s).join("\n")).toContain("(•) A");
  expect(choice(await sent(clickOn(s, "[Send]")))).toEqual([["A"]]);
});

test("single Choice: space on the pick the open other field hides picks it again and closes the field", async () => {
  let s = drive(mouseDoc(OTHER_SRC), keys({ name: "tab" }, ch(" "), { name: "down" }, { name: "down" }, { name: "enter" })).state;
  s = type(s, "Valkey");
  s = drive(s, keys({ name: "tab" }, { name: "backtab" })).state;
  expect(s.active).toBeNull();
  expect(s.drafts["input:one" as never]?.editor.text).toBe("Valkey");
  expect(screenText(s).join("\n")).toContain("( ) A");
  s = drive(s, keys({ name: "up" }, { name: "up" }, ch(" "))).state;
  expect(s.drafts["input:one" as never]).toBeUndefined();
  expect(screenText(s).join("\n")).toContain("(•) A");
  expect(choice(await sent(drive(s, keys({ name: "enter" }))))).toEqual([["A"]]);
});

test("single Choice: Enter on a listed row while the other field is open, empty and not focused says there is nothing to send", () => {
  let s = drive(mouseDoc(OTHER_SRC), keys({ name: "tab" }, { name: "down" }, { name: "down" }, { name: "enter" })).state;
  s = drive(s, keys({ name: "tab" }, { name: "backtab" }, { name: "up" })).state;
  expect(s.active).toBeNull();
  const r = reduce(s, { type: "key", key: { name: "enter" } });
  expect(r.effects).toEqual([]);
  expect(r.state.notice).toBe("nothing to send yet");
});

test("typing into the other field does not render the doc again", () => {
  const s = clickOn(mouseDoc(OTHER_SRC), "( ) something else").state;
  const before = view(s);
  expect(view(type(s, "Valkey"))).toBe(before);
});

test("a doc left with other text typed shows the other option picked when the user comes back, and sends the text", async () => {
  let s = type(clickOn(mouseDoc(OTHER_SRC), "( ) something else").state, "Valkey");
  s = drive(clickOn(s, "the tail").state, keys(ch("["))).state;
  s = drive(s, [
    { type: "loaded", doc: doc("d0", `root = Text("old")`) },
    { type: "key", key: ch("]") },
    { type: "loaded", doc: doc("d1", OTHER_SRC) },
  ]).state;
  expect(screenText(s).join("\n")).toContain("(•) something else");
  expect(choice(await sent(clickOn(s, "[Send]")))).toEqual([["Valkey"]]);
});

test("a replace that leaves the Choice as it was keeps the other text typed into it", async () => {
  const s = type(clickOn(mouseDoc(OTHER_SRC), "( ) something else").state, "Valkey");
  const r = reduce(s, { type: "loaded", doc: doc("d1", OTHER_SRC.replace("the tail", "a new tail")) }).state;
  expect(screenText(r).join("\n")).toContain("a new tail");
  expect(screenText(r).join("\n")).toContain("(•) something else");
  expect(choice(await sent(clickOn(r, "[Send]")))).toEqual([["Valkey"]]);
});

test("multi Choice: the typed other text joins the toggled options; an emptied field leaves it out", async () => {
  let s = clickOn(mouseDoc(OTHER_SRC), "[ ] y").state;
  s = type(clickOn(s, "[ ] more").state, "z");
  s = clickOn(s, "[ ] x").state;
  expect(s.active).toBe("input:many" as never);
  s = type(s, "q");
  expect(s.drafts["input:many" as never]?.editor.text).toBe("zq");
  s = drive(s, keys({ name: "backspace" })).state;
  const both = clickOn(s, "[Send]", 1);
  expect(choice(await sent(both))).toEqual([["x", "y", "z"]]);
  expect(screenText(both.state).join("\n")).toContain("[x] z");
  s = drive(clickOn(both.state, "[x] z").state, keys({ name: "ctrl-u" })).state;
  const emptied = reduce(s, { type: "key", key: { name: "enter" } });
  expect(choice(await sent(emptied))).toEqual([["x", "y"]]);
  s = type(clickOn(emptied.state, "[ ] more").state, "y");
  expect(choice(await sent(reduce(s, { type: "key", key: { name: "enter" } })))).toEqual([["x", "y"]]);
});

test("Input: click the field, paste, Enter sends input feedback; the answer replaces the field and reopens on click", async () => {
  let s = mouseDoc();
  expect(screenText(s).join("\n")).toContain("e.g. 24h");
  s = clickOn(s, "e.g. 24h").state;
  expect(s.active).toBe("input:ttl" as never);
  s = reduce(s, { type: "paste", text: "ＴＷＯ\nＤＡＹＳ" }).state;
  expect(frame(s).cursor?.col).toBe(2 + 2 + strWidth("ＴＷＯ ＤＡＹＳ"));
  const r = reduce(s, { type: "key", key: { name: "enter" } });
  expect(await sent(r)).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, statementId: "ttl" as never, kind: "input", text: "ＴＷＯ ＤＡＹＳ" } }]);
  const after = screenText(r.state).join("\n");
  expect(after).toContain("✓ sent: ＴＷＯ ＤＡＹＳ");
  expect(after).not.toContain("╭");
  const again = clickOn(r.state, "✓ sent").state;
  expect(again.drafts["input:ttl" as never]?.editor.text).toBe("ＴＷＯ ＤＡＹＳ");
});

test("a click in a field's text moves the caret there, counting wide chars as 2 cells", () => {
  let s = clickOn(mouseDoc(), "e.g. 24h").state;
  s = reduce(s, { type: "paste", text: "ＡＢＣ" }).state;
  const at = where(s, "ＡＢＣ");
  s = reduce(s, press({ x: at.x + 2, y: at.y })).state;
  expect(s.drafts["input:ttl" as never]?.editor.cursor).toBe(1);
  expect(frame(s).cursor).toEqual({ row: at.y, col: at.x + 2 });
});

test("footer buttons: Ask opens the ask box, Prev goes back, Unfocus clears focus", () => {
  let s = drive(mouseDoc(), keys({ name: "tab" })).state;
  expect(s.focus).not.toBeNull();
  expect(clickOn(s, "[Unfocus]").state.focus).toBeNull();
  s = clickOn(s, "[Ask]").state;
  expect(s.active).toBe("ask" as never);
  const asked = drive(s, keys(ch("w"), ch("h"), ch("y"), { name: "enter" }));
  expect(asked.effects).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, kind: "ask", text: "why" } }]);
  expect(clickOn(s, "[Prev]").effects).toEqual([{ type: "load", id: "d0" as DocId }]);
});

test("hit-testing a frame is pure: the same cell maps to the same target", () => {
  const s = mouseDoc();
  const f = frame(s);
  const b = where(s, "( ) B");
  expect(hitAt(f, b.x, b.y)).toEqual({ kind: "component", id: "pick" as never, action: "option:1" });
  expect(hitAt(f, 0, b.y)).toEqual({ kind: "block", id: "pick" as never });
  expect(hitAt(f, 1, 0)).toBeNull();
  const field = where(s, "e.g. 24h");
  expect(hitAt(f, field.x, field.y)).toEqual({ kind: "field", key: "input:ttl" as never, row: 0 });
  expect(hitAt(f, where(s, "[Ask]").x, 39)).toEqual({ kind: "footer", action: "ask" });
});

test("a new doc does not pull the user away from an unsent draft", () => {
  const s = drive(mouseDoc(), keys({ name: "tab" }, ch("c"), ch("x"))).state;
  const r = reduce(s, { type: "docs", ids: ["d0", "d1", "d2"] as DocId[] });
  expect(r.effects).toEqual([]);
  expect(r.state.follow).toBe(false);
  expect(stripAnsi(frame(r.state).lines.at(-1)!)).toContain("1 newer");
  expect(r.state.drafts["comment:intro" as never]?.editor.text).toBe("x");
});

const replaced = (s: State, src: string) => reduce(s, { type: "loaded", doc: doc(s.doc!.id, src) });
const WITHOUT_INTRO = `root = Stack([pick, notes])
pick = Choice("Which?", ["A", "B", "C"])
notes = List(["1", "2"])`;

test("a doc rewritten under its id redraws in place without becoming a newer doc", () => {
  const s = mouseDoc();
  const src = MOUSE_SRC.replace(`"hello"`, `"rewritten"`);
  const r = replaced(s, src);
  expect(r.effects).toEqual([]);
  expect(r.state.doc!.source).toBe(src);
  expect([r.state.ids, r.state.index, r.state.follow]).toEqual([s.ids, s.index, s.follow]);
  expect(screenText(r.state).join("\n")).toContain("rewritten");
  expect(stripAnsi(frame(r.state).lines.at(-1)!)).not.toContain("newer");
});

test("a rewrite with no answers to keep renders the new doc once, painting included", () => {
  const s = loaded();
  frame(s);
  const renders = spyOn(render, "renderDoc");
  try {
    frame(replaced(s, SRC.replace(`"hello"`, `"hi"`)).state);
    expect(renders).toHaveBeenCalledTimes(1);
  } finally {
    renders.mockRestore();
  }
});

test("rereading an unchanged doc leaves the state untouched", () => {
  const s = loaded();
  expect(replaced(s, SRC).state).toBe(s);
});

test("a rewrite keeps the scroll position within the new length", () => {
  const s = drive(loaded(), keys(ch("G"))).state;
  expect(s.scroll).toBeGreaterThan(0);
  expect(replaced(s, `root = Text("short")`).state.scroll).toBe(0);
  const mid = replaced(s, SRC.replace(`"14", "15"`, `"14"`)).state;
  expect(mid.scroll).toBe(s.scroll - 1);
});

test("focus stays on a statement the rewrite keeps and clears when it is gone", () => {
  const s = drive(loaded(), keys({ name: "tab" })).state;
  expect(s.focus).toBe("intro" as never);
  expect(replaced(s, SRC.replace(`"hello"`, `"hi"`)).state.focus).toBe("intro" as never);
  expect(replaced(s, WITHOUT_INTRO).state.focus).toBeNull();
});

test("a sent Choice stays answered through a rewrite that leaves it alone, and resets when its options change", () => {
  let s = clickOn(mouseDoc(), "( ) C").state;
  s = clickOn(s, "[Send]").state;
  expect(screenText(s).join("\n")).toContain("✓ sent: C");
  const kept = replaced(s, MOUSE_SRC.replace(`"hello"`, `"rewritten"`)).state;
  expect(screenText(kept).join("\n")).toContain("✓ sent: C");
  const asked = drive(clickOn(kept, "[Ask]").state, keys(ch("q"), { name: "enter" }));
  expect(asked.effects).toEqual([{ type: "emit", feedback: { docId: "d1" as DocId, kind: "ask", text: "q" } }]);
  const reset = replaced(s, MOUSE_SRC.replace(`["A", "B", "C"]`, `["A", "B", "D"]`)).state;
  const screen = screenText(reset).join("\n");
  expect(screen).not.toContain("✓ sent");
  expect(screen).toContain("( ) D");
});

test("unsent text survives a rewrite while its statement exists; an ask box always does", () => {
  const s = drive(loaded(), keys(ch("a"), ch("q"), { name: "tab" }, ch("c"), ch("x"))).state;
  expect(s.active).toBe("comment:intro" as never);
  const kept = replaced(s, SRC.replace(`"hello"`, `"hi"`)).state;
  expect(kept.active).toBe("comment:intro" as never);
  expect(kept.drafts["comment:intro" as never]?.editor.text).toBe("x");
  expect(kept.drafts["ask" as never]?.editor.text).toBe("q");
  const gone = replaced(s, WITHOUT_INTRO).state;
  expect(gone.active).toBeNull();
  expect(gone.drafts["comment:intro" as never]).toBeUndefined();
  expect(gone.drafts["ask" as never]?.editor.text).toBe("q");
});

test("an Input draft survives a rewrite of its question and goes when the statement is no longer a field", () => {
  let s = clickOn(mouseDoc(), "e.g. 24h").state;
  s = reduce(s, { type: "paste", text: "48h" }).state;
  expect(s.active).toBe("input:ttl" as never);
  const kept = replaced(s, MOUSE_SRC.replace(`"How long?"`, `"For how long?"`)).state;
  expect(kept.active).toBe("input:ttl" as never);
  expect(kept.drafts["input:ttl" as never]?.editor.text).toBe("48h");
  const gone = replaced(s, MOUSE_SRC.replace(`Input("How long?", "e.g. 24h")`, `Text("24h it is")`)).state;
  expect(gone.active).toBeNull();
  expect(gone.drafts["input:ttl" as never]).toBeUndefined();
});

test("a comment mark stays while its statement exists and goes with it", () => {
  const s = drive(loaded(), keys({ name: "tab" }, ch("c"), ch("x"), { name: "enter" }, { name: "tab" }, ch("c"), ch("y"), { name: "enter" })).state;
  expect(s.commented).toEqual(["intro", "pick"] as never[]);
  expect(replaced(s, SRC.replace(`"hello"`, `"hi"`)).state.commented).toEqual(["intro", "pick"] as never[]);
  expect(replaced(s, WITHOUT_INTRO).state.commented).toEqual(["pick"] as never[]);
});

test("a rewrite that changes an answered statement's kind under its id does not throw and drops the answer", () => {
  let s = clickOn(mouseDoc(), "( ) C").state;
  s = clickOn(s, "[Send]").state;
  const asInput = replaced(s, MOUSE_SRC.replace(`pick = Choice("Which?", ["A", "B", "C"])`, `pick = Input("Which?", "type one")`)).state;
  const screen = screenText(asInput).join("\n");
  expect(screen).toContain("type one");
  expect(screen).not.toContain("✓ sent");
  let t = clickOn(mouseDoc(), "e.g. 24h").state;
  t = reduce(t, { type: "paste", text: "48h" }).state;
  t = reduce(t, { type: "key", key: { name: "enter" } }).state;
  expect(screenText(t).join("\n")).toContain("✓ sent: 48h");
  const asChoice = replaced(t, MOUSE_SRC.replace(`ttl = Input("How long?", "e.g. 24h")`, `ttl = Choice("How long?", ["24h", "48h"])`)).state;
  expect(screenText(asChoice).join("\n")).toContain("( ) 48h");
});

test("drafts parked on a doc the user left are filtered against the doc as it is when they come back", () => {
  const typed = drive(mouseDoc(), keys({ name: "tab" }, ch("c"), ch("x"), { name: "tab" })).state;
  expect(typed.drafts["comment:intro" as never]?.editor.text).toBe("x");
  const left = reduce(typed, { type: "key", key: ch("[") });
  expect(left.effects).toEqual([{ type: "load", id: "d0" as DocId }]);
  let s = reduce(left.state, { type: "loaded", doc: doc("d0", `root = Text("older")`) }).state;
  s = reduce(s, { type: "key", key: ch("]") }).state;
  const kept = reduce(s, { type: "loaded", doc: doc("d1", MOUSE_SRC.replace(`"hello"`, `"hi"`)) }).state;
  expect(kept.drafts["comment:intro" as never]?.editor.text).toBe("x");
  const without = MOUSE_SRC.replace("[intro, pick, many, ttl]", "[pick, many, ttl]").replace(`intro = Text("hello")\n`, "");
  const gone = reduce(s, { type: "loaded", doc: doc("d1", without) }).state;
  expect(gone.drafts).toEqual({});
});

test("a rewrite that pushes the open field box down keeps its caret on screen", () => {
  const s = drive(loaded(), keys({ name: "tab" }, ch("c"), ch("x"))).state;
  expect(frame(s).cursor).not.toBeNull();
  const pads = Array.from({ length: 12 }, (_, i) => `p${i}`);
  const padded = SRC.replace(
    "root = Stack([intro, pick, notes])",
    `root = Stack([${pads.join(", ")}, intro, pick, notes])\n${pads.map((p) => `${p} = Text("pad")`).join("\n")}`,
  );
  const r = replaced(s, padded).state;
  expect(r.active).toBe("comment:intro" as never);
  expect(r.scroll).toBeGreaterThan(0);
  expect(frame(r).cursor).not.toBeNull();
});

const info = (name: string, latest: string, viewer = false) => ({ name, label: `proj · ${name}`, latest: latest as DocId, viewer });

test("an unpinned viewer adopts the latest session once, then stays put and badges others", () => {
  const s0 = initial({ cols: 60, rows: 10, images: false, files: imageFiles, session: "default", pinned: false });
  const a = reduce(s0, { type: "sessions", list: [info("p2", "d2"), info("p1", "d1")] });
  expect(a.effects).toEqual([{ type: "switch", session: "p2" }]);
  expect(a.state.session).toBe("p2");
  const b = reduce(a.state, { type: "sessions", list: [info("p1", "d3"), info("p2", "d2")] });
  expect(b.effects).toEqual([]);
  expect(b.state.session).toBe("p2");
  expect(stripAnsi(frame(b.state).lines[0]!)).toContain("● 1");
});

test("s jumps to a session with new docs and clears the badge", () => {
  let s = initial({ cols: 60, rows: 10, images: false, files: imageFiles, session: "p1", pinned: true });
  s = reduce(s, { type: "sessions", list: [info("p1", "d1"), info("p2", "d2"), info("p3", "d0")] }).state;
  s = reduce(s, { type: "sessions", list: [info("p3", "d4"), info("p1", "d1"), info("p2", "d2")] }).state;
  const r = reduce(s, { type: "key", key: ch("s") });
  expect(r.effects).toEqual([{ type: "switch", session: "p3" }]);
  expect(r.state.doc).toBeNull();
  expect(stripAnsi(frame(r.state).lines[0]!)).not.toContain("●");
});

test("a session another viewer shows does not badge, and s goes to a fresh session first", () => {
  let s = initial({ cols: 60, rows: 10, images: false, files: imageFiles, session: "p1", pinned: true });
  s = reduce(s, { type: "sessions", list: [info("p1", "d1"), info("p2", "d2", true), info("p3", "d0")] }).state;
  s = reduce(s, { type: "sessions", list: [info("p2", "d5", true), info("p1", "d1"), info("p3", "d0")] }).state;
  expect(stripAnsi(frame(s).lines[0]!)).not.toContain("●");
  s = reduce(s, { type: "sessions", list: [info("p2", "d5", true), info("p3", "d4"), info("p1", "d1")] }).state;
  expect(stripAnsi(frame(s).lines[0]!)).toContain("● 1");
  expect(reduce(s, { type: "key", key: ch("s") }).effects).toEqual([{ type: "switch", session: "p3" }]);
});

const TEXTS = `root = Stack([above, target, below, wide])
above = Text("Above words")
target = Text("Target words")
below = Text("Below words")
wide = Text("ＷＩＤＥ text")`;
const drag = (p: { x: number; y: number }): Event => ({ type: "mouse", mouse: { kind: "drag", button: "left", ...p } });
const release = (p: { x: number; y: number }): Event => ({ type: "mouse", mouse: { kind: "release", ...p } });
const reversedRows = (s: State) => frame(s).lines.flatMap((l, y) => (l.includes("\x1b[7m") ? [y] : []));
const copies = (effects: Effect[]) => effects.filter((e) => e.type === "copy");

test("dragging across rows copies from the press cell through the release cell, and the selection stays painted", () => {
  const s = mouseDoc(TEXTS, 60, 20);
  const from = where(s, "rget words");
  const to = { ...where(s, "Below words"), x: where(s, "Below words").x + 2 };
  const r = drive(s, [press(from), drag({ x: 30, y: from.y }), drag(to), release(to)]);
  expect(copies(r.effects)).toEqual([{ type: "copy", text: "rget words\n\nBel" }]);
  expect(stripAnsi(frame(r.state).lines.at(-1)!)).toContain("copied 3 lines");
  expect(reversedRows(r.state)).toEqual([from.y, from.y + 1, to.y]);
});

test("a key clears the selection", () => {
  const s = mouseDoc(TEXTS, 60, 20);
  const from = where(s, "Above");
  const to = where(s, "Target");
  const r = drive(s, [press(from), drag(to), release(to)]);
  expect(reversedRows(r.state)).not.toEqual([]);
  expect(reversedRows(drive(r.state, keys(ch("j"))).state)).toEqual([]);
});

test("a click without motion copies nothing and paints no selection", () => {
  const s = mouseDoc(TEXTS, 60, 20);
  const p = where(s, "Target");
  const r = drive(s, [press(p), release(p)]);
  expect(copies(r.effects)).toEqual([]);
  expect(r.state.focus).toBe("target" as never);
  expect(reversedRows(r.state)).toEqual([]);
});

test("a selection that starts on the second cell of a wide character copies from the next character", () => {
  const s = mouseDoc(TEXTS, 60, 20);
  const at = where(s, "ＷＩＤＥ");
  const end = { x: at.x + 4, y: at.y };
  const r = drive(s, [press({ x: at.x + 1, y: at.y }), drag(end), release(end)]);
  expect(copies(r.effects)).toEqual([{ type: "copy", text: "ＩＤ" }]);
});

test("y copies the focused statement, or the whole doc with nothing focused; in a comment box it types", () => {
  const s = mouseDoc(TEXTS, 60, 20);
  expect(copies(drive(s, keys({ name: "tab" }, { name: "tab" }, ch("y"))).effects)).toEqual([{ type: "copy", text: "Target words" }]);
  expect(copies(drive(s, keys(ch("y"))).effects)).toEqual([{ type: "copy", text: "Above words\n\nTarget words\n\nBelow words\n\nＷＩＤＥ text" }]);
  const typed = drive(s, keys({ name: "tab" }, ch("c"), ch("y")));
  expect(copies(typed.effects)).toEqual([]);
  expect(typed.state.drafts["comment:above" as never]?.editor.text).toBe("y");
});

test("clicking the session button in the header switches session", () => {
  let s = initial({ cols: 60, rows: 10, images: false, files: imageFiles, session: "p1", pinned: true });
  s = reduce(s, { type: "sessions", list: [info("p1", "d1"), info("p2", "d2")] }).state;
  const header = stripAnsi(frame(s).lines[0]!);
  const x = header.indexOf("⇄");
  const hit = hitAt(frame(s), x, 0);
  expect(hit).toEqual({ kind: "footer", action: "session" });
  expect(reduce(s, { type: "mouse", mouse: { kind: "press", button: "left", x, y: 0 } }).effects).toEqual([{ type: "switch", session: "p2" }]);
});

const clockAt = (h: number, m: number) => new Date(2026, 0, 2, h, m).toISOString();
const HISTORY: Doc[] = [
  { ...doc("d1", "root = Stack([])"), createdAt: clockAt(9, 5) },
  { ...doc("d2", `root = Text("ignored")`), title: "Second one", createdAt: clockAt(10, 30) },
  { ...doc("d3", SRC), createdAt: clockAt(23, 59) },
];
function threeDocs(): State {
  const s0 = initial({ cols: 80, rows: 10, images: false, files: imageFiles, session: "t", pinned: true });
  const a = reduce(s0, { type: "docs", ids: ["d1", "d2", "d3"] as DocId[] }).state;
  return reduce(a, { type: "loaded", doc: HISTORY[2]! }).state;
}
const listRows = (s: State) => screenText(s).slice(1, 4);
const footerText = (s: State) => screenText(s).at(-1)!;

test("h lists the docs newest first with ● on the one on screen, and fills time and title once summarized", () => {
  const r = reduce(threeDocs(), { type: "key", key: ch("h") });
  expect(r.effects).toEqual([{ type: "summarize", ids: ["d1", "d2"] as DocId[] }]);
  expect(listRows(r.state)).toEqual(["▌ ● 23:59  hello", "    --:--  …", "    --:--  …"]);
  expect(footerText(r.state)).toContain("Enter open · j/k move · Esc close");
  const filled = reduce(r.state, { type: "summaries", docs: HISTORY }).state;
  expect(listRows(filled)).toEqual(["▌ ● 23:59  hello", "    10:30  Second one", "    09:05  untitled"]);
  const again = drive(filled, keys({ name: "escape" }, ch("h")));
  expect(again.effects).toEqual([]);
  const empty = initial({ cols: 60, rows: 10, images: false, files: imageFiles, session: "t", pinned: true });
  expect(footerText(reduce(empty, { type: "key", key: ch("h") }).state)).toContain("no docs yet");
});

test("in the history list j/k move the cursor and Enter opens the doc under it", () => {
  const s = drive(threeDocs(), [...keys(ch("h")), { type: "summaries", docs: HISTORY }]).state;
  const down = drive(s, keys(ch("j"))).state;
  expect(listRows(down)).toEqual(["  ● 23:59  hello", "▌   10:30  Second one", "    09:05  untitled"]);
  expect(listRows(drive(down, keys(ch("k"))).state)).toEqual(listRows(s));
  const r = drive(down, keys({ name: "enter" }));
  expect(r.effects).toEqual([{ type: "load", id: "d2" as DocId }]);
  expect(footerText(r.state)).not.toContain("Enter open");
});

test("Esc and h close the history list and leave the doc's scroll where it was", () => {
  const s = drive(threeDocs(), keys(ch("j"), ch("j"))).state;
  expect(s.scroll).toBe(2);
  for (const close of [{ name: "escape" } as Key, ch("h")]) {
    const r = drive(s, keys(ch("h"), ch("j"), close));
    expect(r.effects).toEqual([{ type: "summarize", ids: ["d1", "d2"] as DocId[] }]);
    expect(r.state.scroll).toBe(2);
    expect(screenText(r.state)).toEqual(screenText(s));
  }
});

test("[History] toggles the list, the wheel moves its cursor, and a click on a row opens that doc", () => {
  const s = reduce(threeDocs(), { type: "summaries", docs: HISTORY }).state;
  const open = clickOn(s, "[History]");
  expect(open.effects).toEqual([]);
  expect(footerText(open.state)).toContain("Enter open");
  expect(footerText(clickOn(open.state, "[History]").state)).not.toContain("Enter open");
  const wheeled = reduce(open.state, { type: "mouse", mouse: { kind: "wheel", dy: 1, x: 5, y: 2 } }).state;
  expect(listRows(wheeled)[2]).toStartWith("▌   09:05  untitled");
  const row = where(open.state, "09:05");
  expect(hitAt(frame(open.state), row.x, row.y)).toEqual({ kind: "history", index: 0 });
  const r = reduce(open.state, press(row));
  expect(r.effects).toEqual([{ type: "load", id: "d1" as DocId }]);
  expect(footerText(r.state)).not.toContain("Enter open");
});

test("in the history list [ ] and s close it and act, as a click on their buttons does, while other browse keys wait", () => {
  const s = drive(threeDocs(), [...keys(ch("h")), { type: "summaries", docs: HISTORY }]).state;
  const back = reduce(s, { type: "key", key: ch("[") });
  expect(back.effects).toEqual([{ type: "load", id: "d2" as DocId }]);
  expect(back.state.mode).toEqual({ kind: "idle" });
  expect(reduce(drive(s, keys(ch("j"))).state, { type: "key", key: ch("]") }).effects).toEqual([]);
  const withSessions = reduce(s, { type: "sessions", list: [info("t", "d3"), info("p2", "d9")] }).state;
  expect(reduce(withSessions, { type: "key", key: ch("s") }).effects).toEqual([{ type: "switch", session: "p2" }]);
  for (const k of [ch("c"), ch("a"), ch("y"), ch("/"), { name: "tab" } as Key]) {
    const r = reduce(s, { type: "key", key: k });
    expect(r.effects).toEqual([]);
    expect(r.state).toBe(s);
  }
});

test("reloading the doc on screen changes nothing when its text is the same, and refreshes its summary when it is not", () => {
  const s = threeDocs();
  expect(reduce(s, { type: "loaded", doc: { ...HISTORY[2]! } }).state).toBe(s);
  const kept = drive(s, [...typeText("/hello"), ...keys({ name: "enter" })]).state;
  expect(reduce(kept, { type: "loaded", doc: HISTORY[2]! }).state).toBe(kept);
  const r = reduce(kept, { type: "loaded", doc: { ...HISTORY[2]!, title: "Renamed", source: `root = Text("new words, hello")` } });
  expect(r.effects).toEqual([]);
  expect(r.state.doc?.title).toBe("Renamed");
  expect(r.state.summaries["d3" as DocId]).toEqual({ title: "Renamed", createdAt: HISTORY[2]!.createdAt });
  expect(screenText(r.state).join("\n")).toContain("new words, hello");
  expect(footerText(r.state)).toContain("/hello · match 1/1");
  expect(listRows(drive(r.state, keys({ name: "escape" }, ch("h"))).state)[0]).toContain("Renamed");
});

test("a new doc while the history list is open adds a row on top instead of pulling the user away", () => {
  const s = drive(threeDocs(), [...keys(ch("h")), { type: "summaries", docs: HISTORY }]).state;
  const r = reduce(s, { type: "docs", ids: ["d1", "d2", "d3", "d4"] as DocId[] });
  expect(r.effects).toEqual([{ type: "summarize", ids: ["d4"] as DocId[] }]);
  expect(listRows(r.state).slice(0, 2)).toEqual(["    --:--  …", "▌ ● 23:59  hello"]);
});

const item = (n: number) => (n === 30 ? "alpha Needle here" : n === 55 ? "omega needle there" : `item-${String(n).padStart(2, "0")}`);
const LONG = `root = List(${JSON.stringify(Array.from({ length: 60 }, (_, i) => item(i + 1)))})`;
const typeText = (text: string) => keys(...[...text].map(ch));
const styled = (s: State) => frame(s).lines.join("\n");

test("/ highlights every match as you type and scrolls to the first; n and N step; Enter keeps them; Esc clears", () => {
  const s = mouseDoc(LONG, 80, 12);
  const typed = drive(s, typeText("/needle")).state;
  expect(typed.scroll).toBeGreaterThan(0);
  expect(screenText(typed).join("\n")).toContain("alpha Needle here");
  expect(styled(typed)).toContain("\x1b[1;7mNeedle\x1b[27;22m");
  expect(footerText(typed)).toMatch(/^ \/needle +match 1\/2 $/);
  expect(frame(typed).cursor).toEqual({ row: 11, col: 2 + 6 });

  const kept = drive(typed, keys({ name: "enter" })).state;
  expect(footerText(kept)).toContain("[History]");
  expect(footerText(kept)).toContain("/needle · match 1/2");
  expect(styled(kept)).toContain("\x1b[1;7mNeedle\x1b[27;22m");

  const next = drive(kept, keys(ch("n"))).state;
  expect(footerText(next)).toContain("match 2/2");
  expect(next.scroll).toBeGreaterThan(kept.scroll);
  expect(styled(next)).toContain("\x1b[1;7mneedle\x1b[27;22m");
  const back = drive(next, keys(ch("N"))).state;
  expect(footerText(back)).toContain("match 1/2");
  expect(back.scroll).toBeLessThan(next.scroll);
  expect(screenText(back).join("\n")).toContain("alpha Needle here");

  const scrolled = drive(kept, keys(ch("j"))).state;
  expect(scrolled.scroll).toBe(kept.scroll + 1);
  expect(styled(scrolled)).toContain("\x1b[1;7mNeedle\x1b[27;22m");
  expect(styled(drive(scrolled, keys({ name: "escape" })).state)).not.toMatch(/\x1b\[(1;)?7m/);
});

test("the current match is bold as well as reversed, so n and N show where they went without the counter", () => {
  const s = mouseDoc(`root = List(["alpha Needle here", "omega needle there"])`, 40, 12);
  const kept = drive(s, [...typeText("/needle"), ...keys({ name: "enter" })]).state;
  expect(footerText(kept)).not.toContain("match");
  expect(styled(kept)).toContain("\x1b[1;7mNeedle\x1b[27;22m");
  expect(styled(kept)).toContain("\x1b[7mneedle\x1b[27m");
  const next = drive(kept, keys(ch("n"))).state;
  expect(styled(next)).toContain("\x1b[7mNeedle\x1b[27m");
  expect(styled(next)).toContain("\x1b[1;7mneedle\x1b[27;22m");
});

const FULL = " [Prev] [Next] [History] [Ask] [Unfocus]";
const SHORT = " [<] [>] [Hist] [Ask] [Unfocus]";
const footerWithoutPercent = (s: State) => {
  const line = footerText(s);
  expect(strWidth(line)).toBe(s.cols);
  return line.replace(/ +\d+% $/, "").trimEnd();
};

test("the footer drops its key help, then shortens the newer-doc lead, then the buttons, and never cuts a button", () => {
  const footers = (cols: number) => {
    const s = mouseDoc(LONG, cols, 12);
    const search = (t: State) => drive(t, [...typeText("/needle"), ...keys({ name: "enter" })]).state;
    const older = drive(s, [...keys(ch("[")), { type: "loaded", doc: doc("d0", LONG) }]).state;
    return {
      idle: footerWithoutPercent(s),
      focus: footerWithoutPercent(drive(s, keys({ name: "tab" })).state),
      kept: footerWithoutPercent(search(s)),
      newer: footerWithoutPercent(older),
      keptNewer: footerWithoutPercent(search(older)),
    };
  };
  expect(footers(100)).toEqual({
    idle: `${FULL}  Tab focus · c comment · q quit`,
    focus: `${FULL}  root  c comment · y copy`,
    kept: `${FULL}  /needle · match 1/2 · n next · N prev · Esc clear`,
    newer: `${FULL}  1 newer doc: press ] to view`,
    keptNewer: `${FULL}  1 newer doc: press ] to view · /needle · match 1/2`,
  });
  expect(footers(80)).toEqual({
    idle: `${FULL}  Tab focus · c comment · q quit`,
    focus: `${FULL}  root  c comment · y copy`,
    kept: `${FULL}  /needle · match 1/2`,
    newer: `${FULL}  1 newer doc: press ] to view`,
    keptNewer: `${FULL}  1 newer ] · /needle · match 1/2`,
  });
  expect(footers(60)).toEqual({
    idle: FULL,
    focus: `${FULL}  root`,
    kept: `${FULL}  match 1/2`,
    newer: `${FULL}  1 newer ]`,
    keptNewer: `${SHORT}  1 newer ] · match 1/2`,
  });
  expect(footers(40)).toEqual({ idle: SHORT, focus: SHORT, kept: SHORT, newer: SHORT, keptNewer: SHORT });
});

test("a notice that does not fit is cut with an ellipsis and leaves the buttons as they are", () => {
  const s = drive(mouseDoc(LONG, 60, 12), keys(ch("n"))).state;
  expect(footerWithoutPercent(s)).toBe(`${FULL}  press / to s…`);
});

test("every footer button is drawn whole, and nothing under the scroll percentage hits one", () => {
  for (const cols of [20, 24, 30, 32, 36, 40, 41, 44, 47, 60]) {
    const s = drive(mouseDoc(LONG, cols, 12), keys({ name: "tab" })).state;
    const f = frame(s);
    const y = f.lines.length - 1;
    const row = screenText(s)[y]!;
    expect(strWidth(row)).toBe(cols);
    expect(row).toMatch(/ \d+% $/);
    const buttons = f.regions.filter((r) => r.top === y && r.hit.kind === "footer");
    expect(buttons.length).toBeGreaterThan(0);
    for (const r of buttons) expect(sliceCells(row, r.left, r.right)).toMatch(/^\[[^[\]]+\]$/);
    for (let x = cols - 5; x < cols; x++) expect(hitAt(f, x, y)).toBeNull();
  }
});

test("search without a match keeps the view and says so; n before any search says how to start one", () => {
  const s = mouseDoc(LONG, 80, 12);
  expect(footerText(drive(s, keys(ch("n"))).state)).toContain("press / to search");
  const none = drive(s, typeText("/zzz")).state;
  expect(none.scroll).toBe(0);
  expect(footerText(none)).toMatch(/no match $/);
  expect(footerText(drive(none, keys({ name: "enter" }, ch("n"))).state)).toContain("no match");
  expect(styled(drive(s, keys(ch("/"), { name: "enter" })).state)).toBe(styled(s));
});

test("a paste goes into the search field, a click on the field moves the caret, and a click in the doc ends typing", () => {
  const s = drive(mouseDoc(LONG, 80, 12), keys(ch("/"))).state;
  const pasted = reduce(s, { type: "paste", text: "NEEDLE" }).state;
  expect(footerText(pasted)).toMatch(/^ \/NEEDLE +match 1\/2 $/);
  const caret = reduce(pasted, press({ x: 2 + 3, y: 11 }));
  expect(caret.effects).toEqual([]);
  expect(frame(caret.state).cursor).toEqual({ row: 11, col: 2 + 3 });
  expect(footerText(caret.state)).toMatch(/^ \/NEEDLE +match 1\/2 $/);
  const clicked = reduce(pasted, press({ x: 10, y: 3 })).state;
  expect(footerText(clicked)).toContain("/NEEDLE · match 1/2");
  expect(styled(clicked)).toContain("\x1b[1;7mNeedle\x1b[27;22m");
});

test("a new doc while a query is being typed does not pull the user away", () => {
  const s = drive(mouseDoc(LONG, 80, 12), typeText("/nee")).state;
  const r = reduce(s, { type: "docs", ids: ["d0", "d1", "d2"] as DocId[] });
  expect(r.effects).toEqual([]);
  expect(footerText(r.state)).toMatch(/^ \/nee +match 1\/2 $/);
  const more = drive(r.state, typeText("dle")).state;
  expect(footerText(more)).toMatch(/^ \/needle +match 1\/2 $/);
  expect(footerText(drive(more, keys({ name: "enter" })).state)).toContain("1 newer ] · /needle · match 1/2");
});

test("a query longer than the footer slides so the caret stays in view", () => {
  const s = drive(mouseDoc(LONG, 20, 12), typeText("/needlexyzxyz")).state;
  expect(footerText(s)).toMatch(/^ \/exyzxyz +no match $/);
  expect(frame(s).cursor).toEqual({ row: 11, col: 2 + 7 });
  const home = drive(s, keys({ name: "home" })).state;
  expect(footerText(home)).toMatch(/^ \/needlexy +no match $/);
  expect(frame(home).cursor).toEqual({ row: 11, col: 2 });
});

const manyDocs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    ...doc(`d${String(i + 1).padStart(2, "0")}`, `root = Text("doc-${String(i + 1).padStart(2, "0")}")`),
    createdAt: clockAt(1, i),
  }));
const cursorRow = (s: State) => screenText(s).find((l) => l.startsWith("▌"));

test("a long history list keeps the cursor on screen through page keys, g/G, and a resize", () => {
  const docs = manyDocs(30);
  let s = initial({ cols: 60, rows: 10, images: false, files: imageFiles, session: "t", pinned: true });
  s = reduce(s, { type: "docs", ids: docs.map((d) => d.id) }).state;
  s = drive(s, [{ type: "loaded", doc: docs[29]! }, ...keys(ch("h")), { type: "summaries", docs }]).state;
  const seen = (keys_: Key[]) => {
    s = drive(s, keys(...keys_)).state;
    return [cursorRow(s)?.replace(/.*doc-/, "doc-"), screenText(s)[1]!.replace(/.*doc-/, "doc-")];
  };
  expect(seen([ch("G")])).toEqual(["doc-01", "doc-08"]);
  expect(seen([{ name: "pageup" }])).toEqual(["doc-08", "doc-08"]);
  expect(seen([ch("g")])).toEqual(["doc-30", "doc-30"]);
  expect(seen([ch("j"), ch("j"), ch("j"), ch("j"), ch("j"), ch("j"), ch("j"), ch("j")])).toEqual(["doc-22", "doc-29"]);
  s = reduce(s, { type: "resize", cols: 60, rows: 6 }).state;
  expect(cursorRow(s)).toContain("doc-22");
  expect(screenText(s)).toHaveLength(6);
});

test("h, /, n and N typed into an open comment box go into its text and open nothing", () => {
  const r = drive(mouseDoc(LONG, 80, 12), [...keys(ch("c")), ...typeText("h/nN")]);
  expect(r.effects).toEqual([]);
  expect(screenText(r.state).join("\n")).toContain("│ h/nN");
  expect(footerText(r.state)).toContain("Enter send");
  expect(styled(r.state)).not.toContain("\x1b[7m");
});

const unreadable: State["files"] = {
  exists: () => true,
  pngSize: () => {
    throw new Error("EACCES: permission denied, open '/shot.png'");
  },
};

test("a doc whose component throws is drawn as an error, and history, a replace, asking and quit still work", () => {
  let s = initial({ cols: 100, rows: 10, images: false, files: unreadable, session: "t", pinned: true });
  s = reduce(s, { type: "docs", ids: ["d1", "d2"] as DocId[] }).state;
  s = reduce(s, { type: "loaded", doc: doc("d2", `root = Image("/shot.png")`) }).state;
  const screen = screenText(s).join("\n");
  expect(screen).toContain("This doc could not be drawn");
  expect(screen).toContain("Component Image render failed: EACCES: permission denied");

  const back = reduce(s, { type: "key", key: ch("[") });
  expect(back.effects).toEqual([{ type: "load", id: "d1" as DocId }]);
  const older = reduce(back.state, { type: "loaded", doc: doc("d1", `root = Text("older doc")`) }).state;
  expect(screenText(older).join("\n")).toContain("older doc");

  const fixed = reduce(s, { type: "loaded", doc: doc("d2", `root = Text("drawn again")`) }).state;
  expect(screenText(fixed).join("\n")).toContain("drawn again");
  expect(drive(s, keys(ch("a"), ch("w"), ch("h"), ch("y"), { name: "enter" })).effects).toEqual([
    { type: "emit", feedback: { docId: "d2" as DocId, kind: "ask", text: "why" } },
  ]);
  expect(reduce(s, { type: "key", key: ch("q") }).effects).toEqual([{ type: "quit" }]);
});
