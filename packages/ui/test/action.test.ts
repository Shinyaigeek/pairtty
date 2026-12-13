import { describe, expect, test } from "bun:test";
import type { StatementId } from "@pairtty/store/doc/doc.model";
import { runAction } from "../src/action/action.usecase.ts";
import { plainRender } from "./helpers.ts";

const id = (s: string) => s as StatementId;

const tabs = `$tab = "a"
root = Stack([pick, body])
pick = Choice("Which tab?", ["a", "b"], null, null, $tab, Action([@Set($n, $n + 1)]))
body = Text($tab == "a" ? "A body " + $n : "B body " + $n)
$n = 1
`;

describe("runAction", () => {
  test("with no action the answer goes to the agent as it did before, and state is untouched", async () => {
    const src = `root = Stack([pick])\npick = Choice("Q?", ["x", "y"])\n`;
    expect(await runAction(src, {}, id("pick"), "y")).toEqual({ vars: {}, sent: [{}], urls: [], problem: null });
  });

  test("a bound $variable takes the answer and a Set-only plan sends nothing", async () => {
    const r = await runAction(tabs, {}, id("pick"), "b");
    expect(r).toEqual({ vars: { $tab: "b", $n: 2 }, sent: [], urls: [], problem: null });
  });

  test("an empty plan only binds, so the answer stays in the viewer", async () => {
    const src = `$view = "plan"\nroot = Stack([v])\nv = Choice("Show:", ["plan", "risks"], null, null, $view, Action([]))\n`;
    expect(await runAction(src, {}, id("v"), "risks")).toEqual({ vars: { $view: "risks" }, sent: [], urls: [], problem: null });
  });

  test("the plan runs against the state it is given", async () => {
    const r = await runAction(tabs, { $tab: "b", $n: 5 }, id("pick"), "a");
    expect(r.vars).toEqual({ $tab: "a", $n: 6 });
  });

  test("the doc drawn with the new state shows it", async () => {
    const { vars } = await runAction(tabs, {}, id("pick"), "b");
    expect(plainRender(tabs, 40)).toContain("A body 1");
    expect(plainRender(tabs, 40, { vars })).toContain("B body 2");
  });

  test("@ToAssistant sends its message and context, read after the binding took the answer", async () => {
    const src = `$tab = "a"
root = Stack([pick])
pick = Choice("Q?", ["a", "b"], null, null, $tab, Action([@ToAssistant("switched", {tab: $tab, n: 0})]))
`;
    const r = await runAction(src, {}, id("pick"), "b");
    expect(r.sent).toEqual([{ message: "switched", context: { tab: "b", n: 0 } }]);
  });

  test("a @ToAssistant context is read before the plan's own @Set steps run, as lang-core evaluates it when it draws", async () => {
    const src = `$n = 1\nroot = Stack([go])\ngo = Choice("Go?", ["yes"], null, null, null, Action([@Set($n, 2), @ToAssistant("n", {n: $n})]))\n`;
    expect(await runAction(src, {}, id("go"), "yes")).toEqual({ vars: { $n: 2 }, sent: [{ message: "n", context: { n: 1 } }], urls: [], problem: null });
  });

  test("a multi Choice binds the list of picks, and an Input binds its text", async () => {
    const src = `$picks = []
$name = ""
root = Stack([pick, name])
pick = Choice("Q?", ["a", "b", "c"], true, null, $picks)
name = Input("Name?", null, null, $name, Action([@ToAssistant("named")]))
`;
    expect((await runAction(src, {}, id("pick"), ["a", "c"])).vars).toEqual({ $picks: ["a", "c"], $name: "" });
    expect(await runAction(src, {}, id("name"), "Ada")).toEqual({ vars: { $picks: [], $name: "Ada" }, sent: [{ message: "named" }], urls: [], problem: null });
  });

  test("@OpenUrl comes back as a URL to show, not as anything sent", async () => {
    const src = `root = Stack([go])\ngo = Choice("Open?", ["docs"], null, null, null, Action([@OpenUrl("https://example.com/docs")]))\n`;
    expect(await runAction(src, {}, id("go"), "docs")).toEqual({ vars: {}, sent: [], urls: ["https://example.com/docs"], problem: null });
  });

  test("@Reset puts a variable back to its declared value", async () => {
    const src = `$n = 1\nroot = Stack([go])\ngo = Choice("Reset?", ["yes"], null, null, null, Action([@Reset($n)]))\n`;
    expect((await runAction(src, { $n: 9 }, id("go"), "yes")).vars).toEqual({ $n: 1 });
  });

  test("@Run has no tool to call, so the plan stops there and says so", async () => {
    const src = `$n = 1
save = Mutation("save_it", {})
root = Stack([go])
go = Choice("Save?", ["yes"], null, null, null, Action([@Run(save), @Set($n, 2), @ToAssistant("saved")]))
`;
    const r = await runAction(src, {}, id("go"), "yes");
    expect(r).toEqual({ vars: { $n: 1 }, sent: [], urls: [], problem: "the action stopped at @Run(save): pairtty calls no tools" });
  });

  test("@Run of a Query fetches nothing, and the rest of the plan runs", async () => {
    const src = `$n = 1
rows = Query("list_rows", {}, {rows: []})
root = Stack([go])
go = Choice("Refresh?", ["yes"], null, null, null, Action([@Run(rows), @Set($n, 2)]))
`;
    expect(await runAction(src, {}, id("go"), "yes")).toEqual({
      vars: { $n: 2 },
      sent: [],
      urls: [],
      problem: "@Run(rows) fetched nothing: pairtty calls no tools",
    });
  });

  test("a statement that is not drawn stops with a reason", async () => {
    const r = await runAction(tabs, { $tab: "a" }, id("gone"), "a");
    expect(r).toEqual({ vars: { $tab: "a" }, sent: [], urls: [], problem: "`gone` is not drawn" });
  });
});
