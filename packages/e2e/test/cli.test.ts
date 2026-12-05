import { expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { example, ROOT, useSandbox, type Env, type Sandbox } from "../src/harness.ts";

const box = useSandbox();
const UNBLOCKED_WAITER_EXITS_MS = 500;

const PNG = join(ROOT, "examples/assets/pairtty.png");
const STACK_TRACE = /^\s+at .*:\d+:\d+\)?$|^Bun v\d/m;
const COMMANDS = ["show", "view", "feedback", "guide", "clear", "prune", "mcp"];

const docs = (t: Sandbox, session = "agent-a") => {
  const dir = join(t.home, session, "docs");
  return existsSync(dir) ? readdirSync(dir) : [];
};
const lines = (out: string) => out.split("\n").filter(Boolean);
const items = (out: string) => lines(out).map((l) => JSON.parse(l));

const ask = (text: string) => ({ docId: "d1", kind: "ask", text, at: "2026-11-04T11:29:16.216Z" });

test("no arguments prints the usage and exits 0", () => {
  const r = box.current.cli([]);
  expect(r.code).toBe(0);
  for (const c of COMMANDS) expect(r.out).toContain(`pairtty ${c}`);
});

for (const flag of ["help", "--help", "-h"]) {
  test(`${flag} prints the usage and exits 0`, () => {
    const r = box.current.cli([flag]);
    expect(r.code).toBe(0);
    for (const c of COMMANDS) expect(r.out).toContain(`pairtty ${c}`);
  });
}

for (const flag of ["--version", "-v"]) {
  test(`${flag} prints the version from packages/cli/package.json and exits 0`, () => {
    const r = box.current.cli([flag]);
    expect(r.code).toBe(0);
    expect(r.out.trim()).toBe(JSON.parse(readFileSync(join(ROOT, "packages/cli/package.json"), "utf8")).version);
  });
}

test("an unknown command prints the usage, exits 1 and stores nothing", () => {
  const t = box.current;
  const r = t.cli(["shwo", example("layout")]);
  expect(r.code).toBe(1);
  for (const c of COMMANDS) expect(r.out + r.err).toContain(`pairtty ${c}`);
  expect(r.err).not.toMatch(STACK_TRACE);
  expect(t.sessions()).toEqual([]);
});

test("show stores a doc from a file, from `-` and from stdin with no argument, and the viewer draws each", async () => {
  const t = box.current;
  const v = t.viewer();
  await v.until("No document yet");
  const file = t.file("doc.oui", `root = Text("came from a file")`);
  expect(t.cli(["show", file]).code).toBe(0);
  await v.until("came from a file");
  expect(t.cli(["show", "-"], { stdin: `root = Text("came from dash")` }).code).toBe(0);
  await v.until("came from dash");
  expect(t.cli(["show"], { stdin: `root = Text("came from bare stdin")` }).code).toBe(0);
  await v.until("came from bare stdin");
  expect(docs(t)).toHaveLength(3);
});

test("--title names the doc in the viewer header, over the program's own title", async () => {
  const t = box.current;
  t.show({ source: `title = "From the program"\nroot = Text("body")` }, { title: "From the flag" });
  const v = t.viewer();
  const s = await v.until("From the flag");
  expect(s).not.toContain("From the program");
  t.show({ source: `title = "From the program"\nroot = Text("body")` });
  await v.until("From the program");
});

const REJECTED: [string, string, string][] = [
  [
    "an unknown component, with a did-you-mean",
    `root = Stack([a])\na = Txet("hi")`,
    "<stdin>:2: unknown component `Txet` (did you mean Text?); run `pairtty guide` for the list",
  ],
  ["an undefined name, with a did-you-mean", `root = Stack([intro])\nintor = Text("hi")`, "<stdin>:1: `intro` is not defined (did you mean intor?)"],
  [
    "a bad enum nested in a list",
    `title = "Plan"\nroot = Stack([plan])\nplan = Steps([["Build", "later"]])`,
    `<stdin>:3: Steps argument \`steps[0][1]\`: Invalid option: expected one of "done"|"doing"|"todo"|"failed"`,
  ],
  [
    "a named argument",
    `root = Stack([a])\na = Callout("Done", kind: "success")`,
    "<stdin>:2: OpenUI Lang has no named arguments (`key: value`); pass arguments by position and use null to skip an optional one",
  ],
];

for (const [what, source, expected] of REJECTED) {
  test(`show rejects ${what} on stderr as file:line: message, exits 1 and stores nothing`, () => {
    const t = box.current;
    const r = t.cli(["show"], { stdin: source });
    expect(r.code).toBe(1);
    expect(lines(r.err)).toContain(expected);
    expect(r.out).toBe("");
    expect(t.sessions()).toEqual([]);
  });
}

test('show rejects a """ string and says so, on its line', () => {
  const t = box.current;
  const r = t.cli(["show"], { stdin: `title = "x"\nroot = Text("""hi""")` });
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/^<stdin>:2: .*"""/m);
  expect(t.sessions()).toEqual([]);
});

test("a file's errors carry its name, and a string spanning lines does not shift the line number", () => {
  const t = box.current;
  const file = t.file("bad.oui", `root = Stack([note, a])\nnote = Text("one\ntwo\nthree")\na = Txet("hi")`);
  const r = t.cli(["show", file]);
  expect(r.code).toBe(1);
  expect(r.err).toContain(`${file}:5: unknown component \`Txet\``);
  expect(t.sessions()).toEqual([]);
});

test("show rejects an Image whose file does not exist", () => {
  const t = box.current;
  const r = t.cli(["show"], { stdin: `root = Stack([pic])\npic = Image("no-such-file.png")` });
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/^<stdin>:2: Image/m);
  expect(t.sessions()).toEqual([]);
});

test("show rejects a Flow edge that names an undeclared node", () => {
  const t = box.current;
  const r = t.cli(["show"], { stdin: `root = Stack([graph])\ngraph = Flow([["a", "ghost"]], ["a"])` });
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/^<stdin>:2: Flow.*ghost/m);
  expect(t.sessions()).toEqual([]);
});

test("a relative Image path resolves against the .oui file's directory, not the cwd", async () => {
  const t = box.current;
  const dir = join(t.home, "assets-here");
  mkdirSync(dir);
  copyFileSync(PNG, join(dir, "pic.png"));
  const source = `root = Image("pic.png", "the picture")`;
  const file = t.file("assets-here/doc.oui", source);

  const fromStdin = t.cli(["show"], { stdin: source });
  expect(fromStdin.code).toBe(1);
  expect(fromStdin.err).toMatch(/^<stdin>:1: Image/m);

  expect(t.cli(["show", relative(ROOT, file)]).code).toBe(0);
  const v = t.viewer();
  expect(await v.until("pic.png")).toContain("the picture");
});

test("a relative Image path on stdin resolves against the cwd", () => {
  const t = box.current;
  t.show({ source: `root = Image("${relative(ROOT, PNG)}")` });
  expect(docs(t)).toHaveLength(1);
});

test("show on a missing file exits 1 and stores nothing", () => {
  const t = box.current;
  const r = t.cli(["show", join(t.home, "no-such.oui")]);
  expect(r.code).toBe(1);
  expect(t.sessions()).toEqual([]);
});

test("show on a missing file names the file without a stack trace", () => {
  const t = box.current;
  const missing = join(t.home, "no-such.oui");
  const r = t.cli(["show", missing]);
  expect(r.err).toContain(missing);
  expect(r.err).not.toMatch(STACK_TRACE);
});

test("feedback delivers each item once through the cursor, in order", () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("one"));
  t.appendFeedback("agent-a", ask("two"));
  const first = t.cli(["feedback"]);
  expect(first.code).toBe(0);
  expect(items(first.out)).toEqual([ask("one"), ask("two")]);
  expect(t.cli(["feedback"]).out).toBe("");
  t.appendFeedback("agent-a", ask("three"));
  expect(items(t.cli(["feedback"]).out)).toEqual([ask("three")]);
  expect(t.cli(["feedback"]).out).toBe("");
});

test("feedback with nothing pending prints nothing and exits 0", () => {
  const r = box.current.cli(["feedback"]);
  expect(r).toEqual({ code: 0, out: "", err: "" });
});

test("feedback --peek shows pending items without consuming them", () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("one"));
  expect(items(t.cli(["feedback", "--peek"]).out)).toEqual([ask("one")]);
  expect(items(t.cli(["feedback", "--peek"]).out)).toEqual([ask("one")]);
  expect(items(t.cli(["feedback"]).out)).toEqual([ask("one")]);
  expect(t.cli(["feedback", "--peek"]).out).toBe("");
});

test("feedback --wait stays blocked until an item arrives, then returns it with exit 0", async () => {
  const t = box.current;
  let exited = false;
  const waiter = t.cliAsync(["feedback", "--wait", "--timeout", "20"]).finally(() => (exited = true));
  await Bun.sleep(UNBLOCKED_WAITER_EXITS_MS);
  expect(exited).toBe(false);
  const appended = Date.now();
  t.appendFeedback("agent-a", ask("now"));
  const r = await waiter;
  expect(r.code).toBe(0);
  expect(items(r.out)).toEqual([ask("now")]);
  expect(Date.now() - appended).toBeLessThan(5000);
  expect(t.cli(["feedback"]).out).toBe("");
});

test("feedback --wait returns at once when an item is already pending", async () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("earlier"));
  const r = await t.cliAsync(["feedback", "--wait", "--timeout", "20"]);
  expect(r.code).toBe(0);
  expect(items(r.out)).toEqual([ask("earlier")]);
});

test("feedback --wait --timeout exits 2 with no output and leaves later items undelivered", async () => {
  const t = box.current;
  const started = Date.now();
  const r = await t.cliAsync(["feedback", "--wait", "--timeout", "0.3"]);
  expect(r.code).toBe(2);
  expect(r.out).toBe("");
  expect(Date.now() - started).toBeGreaterThanOrEqual(300);
  t.appendFeedback("agent-a", ask("late"));
  expect(items(t.cli(["feedback"]).out)).toEqual([ask("late")]);
});

test("feedback --wait with a --timeout that is not a number does not block forever", async () => {
  const r = await Promise.race([box.current.cliAsync(["feedback", "--wait", "--timeout", "soon"]), Bun.sleep(3000).then(() => "still blocked")]);
  expect(r).not.toBe("still blocked");
});

test("feedback --wait --peek returns an item without consuming it", async () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("one"));
  const r = await t.cliAsync(["feedback", "--wait", "--peek", "--timeout", "3"]);
  expect(items(r.out)).toEqual([ask("one")]);
  expect(items(t.cli(["feedback"]).out)).toEqual([ask("one")]);
});

test("a --timeout that is not a number is refused with exit 1", () => {
  for (const args of [["--timeout", "soon"], ["--timeout"], ["--timeout", "-1"]]) {
    const r = box.current.cli(["feedback", "--wait", ...args]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("--timeout");
    expect(r.err).not.toMatch(STACK_TRACE);
  }
});

test("a blocked feedback --wait returns a question asked in the viewer", async () => {
  const t = box.current;
  t.show({ source: `root = Text("anything")` });
  const [id] = docs(t);
  const v = t.viewer();
  await v.until("anything");
  const waiter = t.cliAsync(["feedback", "--wait", "--timeout", "10"]);
  v.keys("a");
  await v.until("Enter send");
  v.type("why not both?");
  v.keys("Enter");
  const r = await waiter;
  expect(r.code).toBe(0);
  const [item] = items(r.out);
  expect(item).toMatchObject({ docId: id!.replace(/\.json$/, ""), kind: "ask", text: "why not both?" });
  expect(item.statementId).toBeUndefined();
  expect(Number.isNaN(Date.parse(item.at))).toBe(false);
});

test("guide names every component the README lists", () => {
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  const section = readme.slice(readme.indexOf("Components, grouped as in"), readme.indexOf("`pairtty guide` lists every argument"));
  const components = [...section.matchAll(/`([A-Z]\w+)`/g)].map((m) => m[1]!);
  expect(components).toContain("Stack");
  expect(components).toContain("Input");
  expect(components).toHaveLength(24);
  const r = box.current.cli(["guide"]);
  expect(r.code).toBe(0);
  for (const c of components) expect(r.out).toMatch(new RegExp(`^  ${c}\\(`, "m"));
});

test("every example in the guide is accepted by show", () => {
  const t = box.current;
  const guide = t.cli(["guide"]).out.split("\n");
  const examples: string[] = [];
  guide.forEach((line, i) => {
    if (line.trim() !== "example:" && line !== "Example:") return;
    const indent = line === "Example:" ? "  " : "      ";
    const body: string[] = [];
    for (let j = i + 1; guide[j]?.startsWith(indent); j++) body.push(guide[j]!.slice(indent.length));
    examples.push(body.join("\n"));
  });
  expect(examples.length).toBeGreaterThanOrEqual(24);
  for (const source of examples) {
    const r = t.cli(["show"], { stdin: source });
    expect(`${r.code} ${r.err}\n${source}`).toBe(`0 \n${source}`);
  }
  expect(docs(t)).toHaveLength(examples.length);
}, 120_000);

test("clear deletes this session's docs and pending feedback, and leaves other sessions alone", () => {
  const t = box.current;
  t.show({ source: `root = Text("mine")` });
  t.appendFeedback("agent-a", ask("mine"));
  t.show({ source: `root = Text("theirs")` }, { session: "agent-b" });
  t.appendFeedback("agent-b", ask("theirs"));

  expect(t.cli(["clear"]).code).toBe(0);

  expect(docs(t)).toEqual([]);
  expect(t.cli(["feedback"]).out).toBe("");
  expect(t.sessions()).toEqual(["agent-b"]);
  expect(items(t.cli(["feedback", "--session", "agent-b"]).out)).toEqual([ask("theirs")]);
});

test("feedback after clear starts from a fresh cursor", () => {
  const t = box.current;
  t.appendFeedback("agent-a", ask("a long question that moves the cursor well past the next item"));
  expect(items(t.cli(["feedback"]).out)).toHaveLength(1);
  t.cli(["clear"]);
  t.appendFeedback("agent-a", ask("x"));
  expect(items(t.cli(["feedback"]).out)).toEqual([ask("x")]);
});

test("clear on a session that never drew succeeds", () => {
  expect(box.current.cli(["clear"]).code).toBe(0);
});

const BAD_NAMES: [string, string[], Env][] = [
  ["--session ..", ["--session", ".."], {}],
  ["--session .", ["--session", "."], {}],
  ["PAIRTTY_SESSION=..", [], { PAIRTTY_SESSION: ".." }],
  ["PAIRTTY_SESSION=.", [], { PAIRTTY_SESSION: "." }],
];

for (const [how, flags, env] of BAD_NAMES) {
  test(`${how} is rejected and touches nothing outside PAIRTTY_HOME`, () => {
    const t = box.current;
    const inner = join(t.home, "inner");
    mkdirSync(inner);
    const outerDoc = t.file("docs/keep.json", "{}");
    const outerFeedback = t.file("feedback.jsonl", `${JSON.stringify(ask("outer"))}\n`);
    const innerDoc = t.file("inner/docs/keep.json", "{}");
    const scoped = { ...env, PAIRTTY_HOME: inner };

    for (const args of [
      ["show", ...flags, example("layout")],
      ["feedback", ...flags],
      ["clear", ...flags],
    ]) {
      const r = t.cli(args, { env: scoped });
      expect(r.code).not.toBe(0);
      expect(r.out).toBe("");
    }
    expect(existsSync(outerDoc)).toBe(true);
    expect(readFileSync(outerFeedback, "utf8")).toContain("outer");
    expect(existsSync(innerDoc)).toBe(true);
    expect(readdirSync(join(t.home, "docs"))).toEqual(["keep.json"]);
    expect(readdirSync(inner)).toEqual(["docs"]);
  });
}

test("a session name with a path separator stays inside PAIRTTY_HOME", () => {
  const t = box.current;
  const inner = join(t.home, "inner");
  mkdirSync(inner);
  const env = { PAIRTTY_HOME: inner };
  expect(t.cli(["show", "--session", "../escaped", example("layout")], { env }).code).toBe(0);
  expect(readdirSync(t.home).sort()).toEqual(["inner", "tmux.conf"]);
});

test("a viewer pinned to `..` refuses to start", async () => {
  const v = box.current.viewer({ args: ["--session", ".."] });
  expect(await v.exit()).not.toBe(0);
  expect(v.modes()).toEqual({ mouse: false, alternate: false, cursor: true });
});

test("a rejected session name is reported without a stack trace", () => {
  const r = box.current.cli(["feedback", "--session", ".."]);
  expect(r.err).toContain("..");
  expect(r.err).not.toMatch(STACK_TRACE);
});

test.skipIf(process.env.HERDR_ENV !== "1")("inside herdr, show does not open a pane", () => {
  const t = box.current;
  const herdrEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("HERDR")));
  const panes = () =>
    (
      Bun.spawnSync(["herdr", "pane", "list"])
        .stdout.toString()
        .match(/"pane_id"/g) ?? []
    ).length;
  const before = panes();
  expect(before).toBeGreaterThan(0);
  const r = t.cli(["show", "--session", "herdr-check", example("code")], { env: herdrEnv });
  expect(r.code).toBe(0);
  expect(r.out).toContain("no viewer is open");
  expect(panes()).toBe(before);
});

test("view accepts the same session names show does", async () => {
  const t = box.current;
  t.show({ source: `root = Text("in a slashed session")` }, { session: "a/b" });
  const v = t.viewer({ args: ["--session", "a/b"] });
  await v.until("in a slashed session");
});

test("view --session= with no value falls back to PAIRTTY_SESSION, as show does", async () => {
  const t = box.current;
  t.show({ source: `root = Text("mine")` });
  t.show({ source: `root = Text("newer elsewhere")` }, { session: "other" });
  const v = t.viewer({ args: ["--session="] });
  await v.until("mine");
});

test("show rejects a program with no root statement", () => {
  const t = box.current;
  const r = t.cli(["show"], { stdin: `greeting = Text("hello")` });
  expect(r.code).toBe(1);
  expect(r.err).toBe("<stdin>:1: no `root = Component(...)` statement\n");
  expect(t.sessions()).toEqual([]);
});

test("view outside a terminal says it needs one and exits 1", () => {
  const t = box.current;
  const r = t.cli(["view"]);
  expect(r.code).toBe(1);
  expect(r.out).toBe("");
  expect(r.err).toBe("pairtty view needs an interactive terminal\n");
  expect(t.viewers()).toEqual([]);
});
