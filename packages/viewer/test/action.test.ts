import { expect, test } from "bun:test";
import type { Doc, DocId } from "@pairtty/store/doc/doc.model";
import { imageFiles } from "@pairtty/ui/image.repository";
import { strWidth } from "@pairtty/ui/text/width.model";
import { frame } from "../src/frame.view.ts";
import { initial, type Effect, type Event, type State } from "../src/state/state.model.ts";
import { reduce } from "../src/state/state.usecase.ts";
import { settle } from "./act.ts";

const doc = (id: string, source: string): Doc => ({ id: id as DocId, session: "t", source, baseDir: "/", createdAt: "" });
function shown(src: string): State {
  const s0 = initial({ cols: 70, rows: 30, images: false, files: imageFiles, session: "t", pinned: true });
  return reduce(reduce(s0, { type: "docs", ids: ["d0", "d1"] as DocId[] }).state, { type: "loaded", doc: doc("d1", src) }).state;
}
const screen = (s: State) =>
  frame(s)
    .lines.map((l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""))
    .join("\n");
function press(s: State, text: string, nth = 0): Event {
  const lines = screen(s).split("\n");
  for (let y = 0; y < lines.length; y++) {
    let from = 0;
    for (let i = lines[y]!.indexOf(text); i >= 0; i = lines[y]!.indexOf(text, from)) {
      if (nth-- === 0) return { type: "mouse", mouse: { kind: "press", button: "left", x: strWidth(lines[y]!.slice(0, i)), y } };
      from = i + 1;
    }
  }
  throw new Error(`"${text}" is not on screen:\n${lines.join("\n")}`);
}
const click = (s: State, text: string, nth = 0) => reduce(s, press(s, text, nth));
const emitted = (effects: Effect[]): unknown[] => effects.flatMap((e) => (e.type === "emit" ? [e.feedback] : []));

const TABS = `$tab = "overview"
$views = 0
root = Stack([tab, body])
tab = Choice("Show which part?", ["overview", "risks"], null, null, $tab, Action([@Set($views, $views + 1)]))
body = Text($tab == "overview" ? "The overview, seen " + $views : "The risks, seen " + $views)
`;

async function pickTab(s: State, option: string): Promise<{ state: State; effects: Effect[] }> {
  return settle(click(s, `( ) ${option}`));
}

test("a bound Choice starts on its variable's option; a plan that only sets state redraws the doc and sends the agent nothing", async () => {
  const s = shown(TABS);
  expect(screen(s)).toContain("The overview, seen 0");
  expect(screen(s)).toContain("(•) overview");
  const r = await pickTab(s, "risks");
  expect(r.effects).toEqual([]);
  expect(r.state.vars).toEqual({ $tab: "risks", $views: 1 });
  expect(screen(r.state)).toContain("The risks, seen 1");
  expect(screen(r.state)).toContain("(•) risks");
  expect(screen(r.state)).not.toContain("[Send]");
  const back = await pickTab(r.state, "overview");
  expect(screen(back.state)).toContain("The overview, seen 2");
});

test("@ToAssistant sends its message and context with the choice, and the variables the plan left", async () => {
  const src = `$tab = "a"
root = Stack([pick])
pick = Choice("Tab?", ["a", "b"], null, null, $tab, Action([@ToAssistant("switched tab", {tab: $tab, n: 0})]))
`;
  const r = await settle(click(click(shown(src), "( ) b").state, "[Send]"));
  expect(emitted(r.effects)).toEqual([
    { docId: "d1", statementId: "pick", kind: "choice", value: ["b"], message: "switched tab", context: { tab: "b", n: 0 }, state: { $tab: "b" } },
  ]);
  expect(r.state.notice).toBe('sent "switched tab"');
});

test("an Input with a $variable sets it, and with no action still sends the text as plain input feedback plus the state", async () => {
  const src = `$name = "nobody"
root = Stack([name, hello])
name = Input("Name?", null, null, $name)
hello = Text("Hello, " + $name)
`;
  let s = click(shown(src), "Name?").state;
  s = reduce(s, { type: "paste", text: "Ada" }).state;
  const r = await settle(reduce(s, { type: "key", key: { name: "enter" } }));
  expect(emitted(r.effects)).toEqual([{ docId: "d1", statementId: "name", kind: "input", text: "Ada", state: { $name: "Ada" } }]);
  expect(screen(r.state)).toContain("Hello, Ada");
  expect(screen(r.state)).toContain("✓ sent: Ada");
});

test("a Choice with neither action nor $variable emits exactly the feedback it did before, also in a doc that has state", async () => {
  const src = `$done = 3
root = Stack([pick, count])
pick = Choice("Which?", ["A", "B"])
count = Text("" + $done)
`;
  const r = await settle(click(click(shown(src), "( ) B").state, "[Send]"));
  expect(JSON.stringify(emitted(r.effects))).toBe('[{"docId":"d1","statementId":"pick","kind":"choice","value":["B"]}]');
  expect(r.state.notice).toBe("sent B");
});

test("a multi Choice whose plan stays in the viewer applies each toggle, down to none picked", async () => {
  const src = `$on = ["a"]
root = Stack([pick, count])
pick = Choice("Show:", ["a", "b"], true, null, $on, Action([]))
count = Text("shown: " + @Count($on))
`;
  const both = await settle(click(shown(src), "[ ] b"));
  expect(both.effects).toEqual([]);
  expect(both.state.vars).toEqual({ $on: ["a", "b"] });
  expect(screen(both.state)).toContain("shown: 2");
  const one = await settle(click(both.state, "[x] a"));
  const none = await settle(click(one.state, "[x] b"));
  expect(none.state.vars).toEqual({ $on: [] });
  expect(screen(none.state)).toContain("shown: 0");
});

test("@OpenUrl copies the link and says so, and opens nothing", async () => {
  const src = `root = Stack([go])\ngo = Choice("Open the docs?", ["yes"], null, null, null, Action([@OpenUrl("https://example.com/docs")]))\n`;
  const r = await settle(click(shown(src), "( ) yes"));
  expect(r.effects).toEqual([{ type: "copy", text: "https://example.com/docs" }]);
  expect(r.state.notice).toBe("link copied, pairtty opens none: https://example.com/docs");
});

test("@Run stops the plan, with a notice, and the steps after it do not run", async () => {
  const src = `$n = 0
save = Mutation("save_it", {})
root = Stack([go, count])
go = Choice("Save?", ["yes"], null, null, null, Action([@Run(save), @Set($n, 1), @ToAssistant("saved")]))
count = Text("n = " + $n)
`;
  const r = await settle(click(click(shown(src), "( ) yes").state, "[Send]"));
  expect(r.effects).toEqual([]);
  expect(r.state.notice).toBe("the action stopped at @Run(save): pairtty calls no tools");
  expect(screen(r.state)).toContain("n = 0");
});

test("a replace keeps a variable whose declaration is unchanged and starts over one the agent declared anew", async () => {
  const two = `$tab = "overview"\n$other = 1\n` + TABS.split("\n").slice(1).join("\n");
  const picked = (await pickTab(shown(two), "risks")).state;
  expect(picked.vars).toEqual({ $tab: "risks", $views: 1, $other: 1 });
  const kept = reduce(picked, { type: "loaded", doc: doc("d1", two.replace("Show which part?", "Which part?")) }).state;
  expect(kept.vars).toEqual({ $tab: "risks", $views: 1, $other: 1 });
  expect(screen(kept)).toContain("The risks, seen 1");
  const restarted = reduce(picked, { type: "loaded", doc: doc("d1", two.replace("$views = 0", "$views = 10")) }).state;
  expect(restarted.vars).toEqual({ $tab: "risks", $other: 1 });
  expect(screen(restarted)).toContain("The risks, seen 10");
});

test("variables belong to their doc: leaving it drops them, and an answer that lands after the user left still reaches the agent", async () => {
  const src = TABS.replace("Action([@Set($views, $views + 1)])", 'Action([@Set($views, $views + 1), @ToAssistant("tab")])');
  const sending = click(click(shown(src), "( ) risks").state, "[Send]");
  const left = reduce(reduce(sending.state, { type: "key", key: { name: "char", ch: "[" } }).state, {
    type: "loaded",
    doc: doc("d0", `root = Text("old")`),
  }).state;
  const r = await settle({ state: left, effects: sending.effects });
  expect(emitted(r.effects)).toEqual([
    { docId: "d1", statementId: "tab", kind: "choice", value: ["risks"], message: "tab", state: { $tab: "risks", $views: 1 } },
  ]);
  expect(r.state.vars).toEqual({});
  const back = reduce(reduce(r.state, { type: "key", key: { name: "char", ch: "]" } }).state, { type: "loaded", doc: doc("d1", src) }).state;
  expect(screen(back)).toContain("The overview, seen 0");
});
