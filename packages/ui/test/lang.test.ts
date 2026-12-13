import { expect, spyOn, test } from "bun:test";
import * as render from "../src/render/render.view.tsx";
import { check } from "../src/lang/lang.usecase.ts";
import { formatErrors, statementSource } from "../src/lang/lang.model.ts";
import { z } from "zod";
import { guide, typeOf } from "../src/guide.view.ts";
import { COMPONENTS } from "../src/registry.view.tsx";
import { plainRender, ROOT } from "./helpers.ts";

const errs = (src: string) => {
  const r = check(src, { baseDir: ROOT });
  if (r.ok) throw new Error("expected errors");
  return formatErrors(r.errors);
};

test.each([
  ["unknown component, with a did-you-mean", `root = Stack([a])\na = Txet("x")`, "2: unknown component `Txet` (did you mean Text?)"],
  ["unknown inline component, located at its statement", `root = Stack([intro])\nintro = Card([Txt("x")])`, "2: unknown component `Txt` (did you mean Text?)"],
  [
    "undefined reference, at the line that uses it",
    `root = Stack([intro, body])\nintor = Text("x")\nbody = Text("y")`,
    "1: `intro` is not defined (did you mean intor?)",
  ],
  ["missing required argument", `root = Stack([a])\na = Heading()`, '2: Heading: missing required field "/text"'],
  [
    "wrong enum value",
    `root = Stack([a])\na = Callout("x", "fatal")`,
    '2: Callout: field "/kind" expects one of ["info", "warn", "error", "success"] but got "fatal"',
  ],
  ["wrong type", `root = Stack([a])\na = Sparkline("1,2,3")`, '2: Sparkline: field "/values" expects array but got string'],
  [
    "enum nested in a tuple (zod checks what lang-core skips)",
    `root = Stack([plan])\nplan = Steps([["x", "dun"]])`,
    '2: Steps argument `steps[0][1]`: Invalid option: expected one of "done"|"doing"|"todo"|"failed"',
  ],
  ["tuple arity", `root = KV([["k"]])`, "1: KV argument `pairs[0]`: Too small"],
  ["too many arguments", `root = Stack([a])\na = Text("x", "normal", "extra")`, "2: Text takes 2 arg(s), got 3"],
  ["named arguments", `root = Stack([a])\na = Callout("x", kind: "warn")`, "2: OpenUI Lang has no named arguments"],
  ["triple-quoted strings", `root = Stack([a])\na = Code("ts", """\n  x\n""")`, '2: OpenUI Lang has no """ strings'],
  ["unclosed bracket", `root = Stack([a])\na = Table(["a"], [["x"]]\nb = Text("y")`, "2: unclosed bracket or string starts here"],
  ["no root", `a = Text("x")`, "1: no `root = Component(...)` statement"],
  ["missing image", `root = Image("nope.png")`, "1: Image: image not found"],
  ["flow edge to an undeclared node", `root = Flow([["a", "b"]], ["a"])`, '1: Flow: edge refers to unknown node "b"'],
])("%s", (_name, src, want) => {
  expect(errs(src)).toContain(want);
});

test("a valid program yields its title, statement ids and unreachable-statement warnings", () => {
  const source = `title = "Hi"\nroot = Stack([a, pick])\na = Text("x")\npick = Choice("q", ["y", "n"])\nstray = Text("z")`;
  expect(check(source, { baseDir: ROOT })).toEqual({
    ok: true,
    source,
    title: "Hi",
    statements: ["root", "a", "pick"],
    warnings: [{ line: 5, message: "`stray` is defined but not reachable from root" }],
  });
});

test("null skips an optional positional argument; strings may span lines", () => {
  expect(check(`root = LineChart([["p95", [1, 2]]], "t", null, ["a", "b"])`, { baseDir: ROOT }).ok).toBe(true);
  expect(check(`root = Tree("src/\n  a.ts\ntest/")`, { baseDir: ROOT }).ok).toBe(true);
});

test("statementSource returns a statement as written, continuation lines included", () => {
  const src = `title = "Pick"\nroot = Stack([context, tree, pick])\ncontext = Text("~2k writes/s")\ntree = Tree("src/\n  x = 1\ntest/")\n\npick = Choice("Which?", [\n  "Redis",\n  "Postgres"\n])\n`;
  expect(statementSource(src, "context")).toBe(`context = Text("~2k writes/s")`);
  expect(statementSource(src, "tree")).toBe(`tree = Tree("src/\n  x = 1\ntest/")`);
  expect(statementSource(src, "pick")).toBe(`pick = Choice("Which?", [\n  "Redis",\n  "Postgres"\n])`);
  expect(statementSource(src, "missing")).toBeUndefined();
});

test("statementSource gives a repeated name's last definition, and ends the statement before it at it", () => {
  const src = `root = Stack([a, b])\na = Text("1")\nb = Text("2")\na = Text("3")`;
  expect(statementSource(src, "a")).toBe(`a = Text("3")`);
  expect(statementSource(src, "b")).toBe(`b = Text("2")`);
});

test("a one-line string follows JSON escapes and a string that spans lines is taken as written", () => {
  const blocks = (src: string) => plainRender(src, 40).split("\n").filter(Boolean).slice(0, 2);
  expect(blocks(`root = Markdown("x\\\\*y\\n\\n# h")`)).toEqual(["x*y", "h"]);
  expect(blocks(`root = Markdown("x\\*y\n\n# h")`)).toEqual(["x*y", "h"]);
  expect(blocks(`root = Markdown("x\\*y\\n\\n# h")`)).toEqual(["x*y\\n\\n# h"]);
});

test("every component's own example validates", () => {
  for (const c of COMPONENTS) {
    const r = check(c.example, { baseDir: ROOT });
    expect(r.ok ? "ok" : `${c.name}: ${formatErrors(r.errors)}`).toBe("ok");
  }
});

// No program is known to validate and then fail to draw, so the failure is put in place of the renderer.
test("a program that validates but does not draw is an error at the root statement", () => {
  const draws = spyOn(render, "renderDoc").mockImplementation(() => {
    throw new Error("Component Flow render failed: undefined is not an object");
  });
  try {
    expect(check(`title = "Plan"\nroot = Flow([["a", "b"]])`, { baseDir: ROOT })).toEqual({
      ok: false,
      errors: [{ line: 2, message: "the program is valid but pairtty could not draw it: Component Flow render failed: undefined is not an object" }],
    });
  } finally {
    draws.mockRestore();
  }
});

test("the guide lists every component with typed, described arguments and its example", () => {
  const g = guide();
  for (const c of COMPONENTS) expect(g).toContain(`  ${c.name}(`);
  expect(g).toContain("Flow(edges, nodes?, direction?, title?)");
  expect(g).toContain('steps: [string, "done" | "doing" | "todo" | "failed", string?][]. each step is [label, status, detail?]');
  expect(g).toContain("There are no named arguments");
  expect(g).not.toMatch(/stream|form|Query\(|Mutation\(/i);
});

test("the guide names a type it has no wording for by its zod kind, and an untyped value a Component", () => {
  expect(typeOf(z.any())).toBe("Component");
  expect(typeOf(z.null())).toBe("null");
});

test("errors come back sorted by line and at most 12", () => {
  const lines = Array.from({ length: 14 }, (_, i) => `s${i} = Heading()`);
  const src = `root = Stack([${lines.map((_, i) => `s${i}`).join(", ")}])\n${[...lines].reverse().join("\n")}`;
  const r = check(src, { baseDir: ROOT });
  if (r.ok) throw new Error("expected errors");
  expect(r.errors).toHaveLength(12);
  expect(r.errors.map((e) => e.line)).toEqual(Array.from({ length: 12 }, (_, i) => i + 2));
});

test.each([
  ["string concatenation", `root = Text("a" + "b")`, "ab"],
  ["a state variable at its default", `root = Stack([t])\n$n = 3\nt = Text("n is " + $n)`, "n is 3"],
  ["a ternary", `root = Text(1 > 0 ? "yes" : "no")`, "yes"],
  ["an object with bare keys and member access", `root = Stack([t])\nd = {a: 1}\nt = Text("v " + d.a)`, "v 1"],
  ["@Each over a list of objects", `root = Stack(@Each(items, "it", Text(it.name)))\nitems = [{name: "a"}, {name: "b"}]`, "a\n\nb"],
])("an expression is checked and drawn as its value: %s", (_name, src, drawn) => {
  const r = check(src, { baseDir: ROOT });
  if (!r.ok) throw new Error(formatErrors(r.errors));
  expect(plainRender(r.source, 40).trim()).toBe(drawn);
});

test("an argument is checked as the value it evaluates to", () => {
  expect(check(`root = Callout("x", 1 > 0 ? "warn" : "fatal")`, { baseDir: ROOT }).ok).toBe(true);
  expect(errs(`root = Callout("x", 1 < 0 ? "warn" : "fatal")`)).toContain("1: Callout argument `kind`: Invalid option");
  expect(errs(`root = Text(1 + 2)`)).toContain("1: Text argument `text`: Invalid input: expected string, received number");
  expect(errs(`root = Text(@Nope("x"))`)).toContain('1: Nope: Unknown function "@Nope"');
});

test("a named argument is still refused after a comment and next to an object or a ternary", () => {
  expect(errs(`root = Stack([a])\na = Callout("x", // the kind\n  kind: "warn")`)).toContain("3: OpenUI Lang has no named arguments");
  expect(errs(`root = Stack([a])\nd = {kind: "warn"}\na = Callout(1 > 0 ? "x" : "y", kind: d.kind)`)).toContain("3: OpenUI Lang has no named arguments");
});

test("a Query is accepted at its defaults, with a warning that pairtty calls no tools", () => {
  const src = `root = KV([["Open", "" + @Count(tickets.rows)]])\ntickets = Query("listTickets", {}, { rows: [] })`;
  const r = check(src, { baseDir: ROOT });
  if (!r.ok) throw new Error(formatErrors(r.errors));
  expect(r.warnings).toEqual([{ line: 2, message: "`tickets` is a Query, and pairtty calls no tools, so it keeps the value it starts with" }]);
  expect(plainRender(r.source, 40).trim()).toBe("Open  0");
});

test("a Query member is drawn at its default, also as a whole string argument", () => {
  const r = check(`root = Stack([a, b])\nq = Query("t", {}, {s: "hello", rows: ["r0"]})\na = Text(q.s)\nb = Text(q.rows[0])`, { baseDir: ROOT });
  if (!r.ok) throw new Error(formatErrors(r.errors));
  expect(plainRender(r.source, 40).trim()).toBe("hello\n\nr0");
});

test("a program that grows past the limit once its statements are copied out is refused before it is evaluated", () => {
  const doubled = [`a0 = "x"`, ...Array.from({ length: 29 }, (_, i) => `a${i + 1} = a${i} + a${i}`), `root = Text(a29 == "" ? "empty" : "ok")`].join("\n");
  expect(errs(doubled)).toContain(
    "31: the program grows past 1000000 characters once every statement is copied to where it is used; use a statement fewer times",
  );
  const stacked = [`b0 = Text("x")`, ...Array.from({ length: 30 }, (_, i) => `b${i + 1} = Stack([b${i}, b${i}])`), `root = b30`].join("\n");
  expect(errs(stacked)).toStartWith("32: the program grows past");
  const rows = `root = Stack(@Each(items, "i", Text("row " + i)))\nitems = [${Array.from({ length: 200 }, (_, i) => i).join(", ")}]`;
  expect(check(rows, { baseDir: ROOT }).ok).toBe(true);
});

test("a Query whose defaults read itself is an error, not a stack overflow", () => {
  expect(errs(`root = Text(q.a)\nq = Query("t", {}, {a: q.a})`)).toBe("1: Text argument `text`: Invalid input: expected string, received undefined");
});

test("a Choice or Input takes a $variable to bind and an action plan", () => {
  const src = `$tab = "a"
$n = 0
$name = ""
root = Stack([pick, name])
pick = Choice("Tab?", ["a", "b"], null, null, $tab, Action([@Set($n, $n + 1), @ToAssistant("picked", {tab: $tab})]))
name = Input("Name?", null, null, $name, @ToAssistant("named"))`;
  const r = check(src, { baseDir: ROOT });
  if (!r.ok) throw new Error(formatErrors(r.errors));
  expect(r.warnings).toEqual([]);
  expect(check(`$picks = []\nroot = Stack([c])\nc = Choice("Q?", ["a", "b"], true, null, $picks)`, { baseDir: ROOT }).ok).toBe(true);
});

test("a Choice or Input refuses a value that is not a $variable, a binding of the wrong type, and an action that is not a plan", () => {
  expect(errs(`root = Stack([c])\nc = Choice("Q?", ["a"], null, null, "a")`)).toBe("2: Choice argument `value`: expected a $variable, such as $answer");
  expect(errs(`$n = 3\nroot = Stack([c])\nc = Input("Q?", null, null, $n)`)).toContain(
    "3: Input argument `value`: Invalid input: expected string, received number",
  );
  expect(errs(`root = Stack([c])\nc = Choice("Q?", ["a"], null, null, null, "go")`)).toContain("2: Choice argument `action`");
  expect(errs(`root = Stack([c])\nc = Input("Q?", null, null, $name)`)).toBe(
    '2: Input argument `value`: `$name` has no starting value; declare one, e.g. `$name = ""`',
  );
});

test("a Choice or Input that is not a statement of its own is drawn with a warning that it cannot be answered", () => {
  const warned = (src: string) => {
    const r = check(src, { baseDir: ROOT });
    if (!r.ok) throw new Error(formatErrors(r.errors));
    return r.warnings.map((w) => `${w.line}: ${w.message}`);
  };
  const w =
    "1: this `Choice` is not a statement of its own, so the user cannot answer it; write `name = Choice(...)` and use `name` directly, not inside @Each or a ternary";
  expect(warned(`root = Stack(@Each(items, "i", c))\nitems = [1, 2]\nc = Choice("Pick?", ["a", "b"])`)).toEqual([w]);
  expect(warned(`root = Stack([1 > 0 ? c : d])\nc = Choice("Pick?", ["a", "b"])\nd = Text("no")`)).toEqual([w]);
  expect(warned(`root = Stack([Choice("Pick?", ["a", "b"])])`)).toEqual([w]);
  expect(warned(`root = Stack([c])\nc = Choice("Pick?", ["a", "b"])`)).toEqual([]);
});
