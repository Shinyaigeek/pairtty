import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useSandbox, type Sandbox } from "../src/harness.ts";

const box = useSandbox();

const header = (screen: string) => screen.split("\n")[0]!;
const stored = (t: Sandbox) => t.docIds().map((id) => JSON.parse(readFileSync(join(t.home, "agent-a", "docs", `${id}.json`), "utf8")));

test("show --stream draws each chunk in the open viewer as it arrives, then the finished doc, and prints what show prints", async () => {
  const t = box.current;
  const v = t.viewer();
  await v.until("No document yet");
  const s = t.stream(["--title", "Rollout"]);

  s.write('root = Stack([first, second, third])\nfirst = Callout("first part", "info")\nsecond = Te');
  const one = await v.until("first part");
  expect(header(one)).toContain("Rollout");
  expect(header(one)).toContain("▸ streaming");
  expect(header(one)).toContain("1/1");
  expect(one).not.toContain("second");
  expect(stored(t)).toMatchObject([{ streaming: true }]);

  s.write('xt("second part, cut off he');
  const two = await v.until("second part, cut off he");
  expect(two).toContain("first part");
  expect(header(two)).toContain("▸ streaming");
  expect(two).not.toContain("problem");

  s.write('re")\nthird = List(["third part"])\n');
  const r = await s.end();
  const [id] = t.docIds();
  expect(r).toEqual({ code: 0, out: `shown ${id} in the open viewer\n`, err: "" });
  const done = await v.until((screen) => screen.includes("third part") && !header(screen).includes("streaming"));
  expect(done).toContain("second part, cut off here");
  expect(header(done)).toContain("1/1");
  expect(stored(t)).toHaveLength(1);
  expect(stored(t)[0].streaming).toBeUndefined();
});

test("a stream that names an unknown component says so under what it drew, and ends as a doc that could not be drawn with exit 1", async () => {
  const t = box.current;
  const v = t.viewer();
  await v.until("No document yet");
  const s = t.stream();

  s.write('root = Stack([kept, lost])\nkept = Text("kept on screen")\nlost = Nope("x")\n');
  const during = await v.until("problem in what has arrived");
  expect(during).toContain("kept on screen");
  expect(during).toContain("lost: unknown component `Nope`");

  const r = await s.end();
  expect(r.code).toBe(1);
  expect(r.out).toBe("");
  expect(r.err).toContain("<stdin>:3: unknown component `Nope`");
  const after = await v.until("This doc could not be drawn");
  expect(header(after)).not.toContain("streaming");
  v.keys("q");
  expect(await v.exit()).toBe(0);
});

test("a stream stopped with Ctrl-C ends its doc where it is, says it was cut with exit 130, and the viewer stops marking it as streaming", async () => {
  const t = box.current;
  const v = t.viewer();
  await v.until("No document yet");
  const s = t.stream();
  s.write('root = Text("all that arrived")\n');
  await v.until((screen) => screen.includes("all that arrived") && header(screen).includes("▸ streaming"));
  const r = await s.interrupt();
  expect(r).toEqual({
    code: 130,
    out: `shown ${t.docIds()[0]} in the open viewer\n`,
    err: "pairtty: SIGINT ended the stream before stdin did; the doc holds what had arrived\n",
  });
  const after = await v.until((screen) => !header(screen).includes("streaming"));
  expect(after).toContain("all that arrived");
  expect(stored(t)[0].streaming).toBeUndefined();
});
