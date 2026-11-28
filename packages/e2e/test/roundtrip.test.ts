import { expect, test } from "bun:test";
import { useSandbox, type Viewer } from "../src/harness.ts";

const box = useSandbox();

const jsonLines = (text: string) =>
  text
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

const QUESTION = `title = "Pick a store"
root = Stack([pick])
pick = Choice("Which store?", ["Redis", "Postgres"])`;

const answerSecondOptionWithKeys = async (v: Viewer) => {
  v.keys("Tab", "Down", "Enter");
  await v.until("sent: Postgres");
};
const answerWithMouse = async (v: Viewer, option: string, question = "Which store?") => {
  v.click(`( ) ${option}`);
  await v.until(`(•) ${option}`);
  v.click("[Send]", { below: question });
  await v.until(`sent: ${option}`);
};

test("MCP: an agent renders, the user answers a Choice with keys, await_feedback returns it", async () => {
  const t = box.current;
  const m = t.mcp();
  expect((await m.tool("render_ui", { source: QUESTION })).text).toContain("pick");
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("Which store?");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  await answerSecondOptionWithKeys(v);
  const [answer] = jsonLines((await reply).text);
  expect(answer).toMatchObject({ docId: doc, statementId: "pick", kind: "choice", value: ["Postgres"] });
  expect(Number.isNaN(Date.parse(answer.at))).toBe(false);
});

test("MCP: an agent renders, the user answers a Choice with the mouse, await_feedback returns it", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: QUESTION });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("Which store?");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  await answerWithMouse(v, "Postgres");
  expect(jsonLines((await reply).text)).toEqual([
    {
      docId: doc,
      statementId: "pick",
      statement: 'pick = Choice("Which store?", ["Redis", "Postgres"])',
      kind: "choice",
      value: ["Postgres"],
      title: "Pick a store",
      at: expect.any(String),
    },
  ]);
});

test("MCP: a multi Choice sends every toggled option, clicked on and off", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: `root = Stack([extras])\nextras = Choice("Also set up:", ["metrics", "alerts", "runbook"], true)` });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("Also set up:");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  v.click("[ ] metrics");
  await v.until("[x] metrics");
  v.click("[ ] runbook");
  await v.until("[x] runbook");
  v.click("[ ] alerts");
  await v.until("[x] alerts");
  v.click("[x] alerts");
  await v.until("[ ] alerts");
  v.click("[Send]", { below: "Also set up:" });
  expect(jsonLines((await reply).text)).toEqual([
    {
      docId: doc,
      statementId: "extras",
      statement: 'extras = Choice("Also set up:", ["metrics", "alerts", "runbook"], true)',
      kind: "choice",
      value: ["metrics", "runbook"],
      at: expect.any(String),
    },
  ]);
});

test("MCP: an Input answered with keys comes back as input feedback", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: `root = Stack([ttl])\nttl = Input("What TTL?", "e.g. 24h")` });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("What TTL?");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  v.keys("Tab", "Enter");
  await v.until("Enter send");
  v.type("48h");
  v.keys("Enter");
  expect(jsonLines((await reply).text)).toEqual([
    { docId: doc, statementId: "ttl", statement: 'ttl = Input("What TTL?", "e.g. 24h")', kind: "input", text: "48h", at: expect.any(String) },
  ]);
  await v.until("sent: 48h");
});

test("MCP: an Input answered with the mouse comes back as input feedback", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: `root = Stack([ttl])\nttl = Input("What TTL?", "e.g. 24h")` });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("What TTL?");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  v.click("e.g. 24h");
  await v.until("[Send]");
  v.type("ＴＷＯ");
  await v.until("ＴＷＯ");
  v.click("[Send]", { below: "What TTL?" });
  expect(jsonLines((await reply).text)).toEqual([
    { docId: doc, statementId: "ttl", statement: 'ttl = Input("What TTL?", "e.g. 24h")', kind: "input", text: "ＴＷＯ", at: expect.any(String) },
  ]);
});

test("MCP: a comment on a statement, typed with keys, carries that statement's id", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: `root = Stack([context])\ncontext = Text("~2k writes/s")` });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("~2k writes/s");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  v.keys("Tab", "c");
  await v.until("Enter send");
  v.type("ｈｅｒｅ ｉｔ ｉｓ 5k");
  v.keys("Enter");
  expect(jsonLines((await reply).text)).toEqual([
    { docId: doc, statementId: "context", statement: 'context = Text("~2k writes/s")', kind: "comment", text: "ｈｅｒｅ ｉｔ ｉｓ 5k", at: expect.any(String) },
  ]);
});

test("CLI: feedback carries the commented statement's source and the doc's title", async () => {
  const t = box.current;
  const context = `context = Text("Session store:\n~2k writes/s, 24h TTL.")`;
  t.show({ source: `title = "Pick a database"\nroot = Stack([context, pick_db])\n${context}\npick_db = Choice("Which one?", ["Redis", "Postgres"])` });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("~2k writes/s");
  v.keys("Tab", "c");
  await v.until("Enter send");
  v.type("5k writes/s, not 2k");
  v.keys("Enter");
  await v.until("comment sent");
  const r = t.cli(["feedback"]);
  expect(jsonLines(r.out)).toEqual([
    { docId: doc, statementId: "context", kind: "comment", text: "5k writes/s, not 2k", statement: context, title: "Pick a database", at: expect.any(String) },
  ]);
});

test("MCP: a comment through the hover 💬 and Send carries that statement's id", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: `root = Stack([head, context])\nhead = Heading("Facts")\ncontext = Text("~2k writes/s")` });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("~2k writes/s");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  v.hover(v.locate("~2k writes/s"));
  await v.until("💬");
  v.click("💬", { below: "~2k writes/s" });
  await v.until("[Cancel]");
  v.type("5k, not 2k");
  await v.until("5k, not 2k");
  v.click("[Send]", { below: "~2k writes/s" });
  expect(jsonLines((await reply).text)).toEqual([
    { docId: doc, statementId: "context", statement: 'context = Text("~2k writes/s")', kind: "comment", text: "5k, not 2k", at: expect.any(String) },
  ]);
});

test("MCP: a comment with nothing focused lands on root", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: `root = Stack([context])\ncontext = Text("~2k writes/s")` });
  const v = t.viewer();
  await v.until("~2k writes/s");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  v.keys("c");
  await v.until("Enter send");
  v.type("the whole thing");
  v.keys("Enter");
  expect(jsonLines((await reply).text)).toMatchObject([{ statementId: "root", kind: "comment", text: "the whole thing" }]);
});

test("MCP: a question through the footer Ask has no statementId", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: QUESTION });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("Which store?");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  v.click("[Ask]");
  await v.until("[Cancel]");
  v.type("why not both?");
  await v.until("why not both?");
  v.click("[Send]", { below: "why not both?" });
  expect(jsonLines((await reply).text)).toEqual([{ docId: doc, kind: "ask", text: "why not both?", title: "Pick a store", at: expect.any(String) }]);
});

test("a cancelled comment sends nothing", async () => {
  const t = box.current;
  t.show({ source: `root = Stack([context])\ncontext = Text("~2k writes/s")` });
  const v = t.viewer();
  await v.until("~2k writes/s");
  v.keys("Tab", "c");
  await v.until("[Cancel]");
  v.type("never mind");
  await v.until("never mind");
  v.keys("Escape");
  await v.until((s) => !s.includes("never mind"));
  v.keys("a");
  await v.until("Enter send");
  v.type("the next one");
  v.keys("Enter");
  expect(await t.nextFeedback()).toMatchObject({ kind: "ask", text: "the next one" });
  expect(t.feedback()).toEqual([]);
});

test("CLI: show, a keyboard answer, and feedback --wait", async () => {
  const t = box.current;
  t.show({ source: QUESTION });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("Which store?");
  const waiter = t.cliAsync(["feedback", "--wait", "--timeout", "15"]);
  await answerSecondOptionWithKeys(v);
  const r = await waiter;
  expect(r.code).toBe(0);
  expect(jsonLines(r.out)).toEqual([
    {
      docId: doc,
      statementId: "pick",
      statement: 'pick = Choice("Which store?", ["Redis", "Postgres"])',
      kind: "choice",
      value: ["Postgres"],
      title: "Pick a store",
      at: expect.any(String),
    },
  ]);
});

test("CLI: show, a mouse answer, and feedback --wait", async () => {
  const t = box.current;
  t.show({ source: QUESTION });
  const [doc] = t.docIds();
  const v = t.viewer();
  await v.until("Which store?");
  const waiter = t.cliAsync(["feedback", "--wait", "--timeout", "15"]);
  await answerWithMouse(v, "Redis");
  const r = await waiter;
  expect(r.code).toBe(0);
  expect(jsonLines(r.out)).toEqual([
    {
      docId: doc,
      statementId: "pick",
      statement: 'pick = Choice("Which store?", ["Redis", "Postgres"])',
      kind: "choice",
      value: ["Redis"],
      title: "Pick a store",
      at: expect.any(String),
    },
  ]);
});

test("the agent renders a new doc in response, the viewer follows, and the next answer names the new doc", async () => {
  const t = box.current;
  const m = t.mcp();
  await m.tool("render_ui", { source: QUESTION });
  const [first] = t.docIds();
  const v = t.viewer();
  await v.until("Which store?");
  const reply = m.tool("await_feedback", { timeout_s: 15 });
  await answerWithMouse(v, "Postgres");
  const [answer] = jsonLines((await reply).text);
  expect(answer.docId).toBe(first);

  await m.tool("render_ui", { source: `title = "TTL"\nroot = Stack([next_q])\nnext_q = Choice("Using ${answer.value[0]}. Which TTL?", ["1h", "24h"])` });
  const second = t.docIds().find((d) => d !== first)!;
  const s = await v.until("Using Postgres. Which TTL?");
  expect(s).not.toContain("Which store?");

  const followUp = m.tool("await_feedback", { timeout_s: 15 });
  await answerWithMouse(v, "24h", "Which TTL?");
  expect(jsonLines((await followUp).text)).toEqual([
    {
      docId: second,
      statementId: "next_q",
      statement: 'next_q = Choice("Using Postgres. Which TTL?", ["1h", "24h"])',
      kind: "choice",
      value: ["24h"],
      title: "TTL",
      at: expect.any(String),
    },
  ]);
});

test("an answer given to an older doc in history names that older doc", async () => {
  const t = box.current;
  t.show({ source: QUESTION });
  const [first] = t.docIds();
  t.show({ source: `root = Text("the newer doc")` });
  const v = t.viewer();
  await v.until("the newer doc");
  v.keys("[");
  await v.until("Which store?");
  await answerWithMouse(v, "Redis");
  expect(await t.nextFeedback()).toMatchObject({ docId: first, statementId: "pick", value: ["Redis"] });
});

test("two agents with two sessions each get only their own answers", async () => {
  const t = box.current;
  const one = t.mcp({ env: { PAIRTTY_SESSION: "agent-one" } });
  const two = t.mcp({ env: { PAIRTTY_SESSION: "agent-two" } });
  await one.tool("render_ui", { source: `root = Stack([pick])\npick = Choice("Question for one", ["alpha", "beta"])` });
  const v = t.viewer({ args: ["--session", "agent-one"] });
  await v.until("Question for one");
  await two.tool("render_ui", { source: `root = Stack([pick])\npick = Choice("Question for two", ["gamma", "delta"])` });
  await v.until("● 1");

  let twoAnswered = false;
  const oneReply = one.tool("await_feedback", { timeout_s: 15 });
  const twoReply = two.tool("await_feedback", { timeout_s: 15 }).finally(() => (twoAnswered = true));

  await answerWithMouse(v, "beta", "Question for one");
  const [fromOne] = jsonLines((await oneReply).text);
  expect(fromOne).toMatchObject({ docId: t.docIds("agent-one")[0], statementId: "pick", value: ["beta"] });
  expect(twoAnswered).toBe(false);

  v.keys("s");
  await v.until("Question for two");
  await answerWithMouse(v, "gamma", "Question for two");
  const [fromTwo] = jsonLines((await twoReply).text);
  expect(fromTwo).toMatchObject({ docId: t.docIds("agent-two")[0], statementId: "pick", value: ["gamma"] });

  expect(t.feedback("agent-one")).toEqual([]);
  expect(t.feedback("agent-two")).toEqual([]);
});

test("render_ui reports whether the viewer is on this session, on another, or absent", async () => {
  const t = box.current;
  const m = t.mcp();
  const other = t.mcp({ env: { PAIRTTY_SESSION: "agent-b" } });

  expect((await m.tool("render_ui", { source: QUESTION })).text).toContain("No viewer is running");

  const v = t.viewer();
  await v.until("Which store?");
  const here = (await m.tool("render_ui", { source: QUESTION })).text;
  expect(here).toContain("open pairtty viewer");
  expect(here).not.toContain("No viewer is running");
  expect(here).not.toContain("another session");

  const elsewhere = (await other.tool("render_ui", { source: QUESTION })).text;
  expect(elsewhere).toContain("another session (agent-a)");
  expect(elsewhere).not.toContain("No viewer is running");

  v.keys("q");
  await v.exit();
  expect((await m.tool("render_ui", { source: QUESTION })).text).toContain("No viewer is running");
});

test("after the user switches sessions, render_ui reports the viewer on the session it switched to", async () => {
  const t = box.current;
  const m = t.mcp();
  const other = t.mcp({ env: { PAIRTTY_SESSION: "agent-b" } });
  await m.tool("render_ui", { source: QUESTION });
  const v = t.viewer();
  await v.until("Which store?");
  await other.tool("render_ui", { source: `root = Text("from agent b")` });
  await v.until("● 1");
  v.keys("s");
  await v.until("from agent b");
  expect((await other.tool("render_ui", { source: `root = Text("again")` })).text).toContain("open pairtty viewer");
  expect((await m.tool("render_ui", { source: QUESTION })).text).toContain("another session (agent-b)");
});
