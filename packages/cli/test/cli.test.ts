import { beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appendFeedback, peekFeedbackQuietly } from "@pairtty/store/feedback/feedback.repository";
import { listDocs, loadDoc } from "@pairtty/store/doc/doc.repository";
import { session } from "@pairtty/store/session/session.repository";
import type { DocId } from "@pairtty/store/doc/doc.model";
import { version } from "../package.json" with { type: "json" };
import { main } from "../src/cli.command.ts";
import { sandbox } from "./sandbox.ts";

const box = sandbox("cli");
let dir = "";
beforeEach(() => {
  dir = box.reset();
});

class Exit extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
  }
}

async function run(...argv: string[]) {
  return runWith(undefined, ...argv);
}

async function* chunks(...texts: string[]) {
  for (const t of texts) yield new TextEncoder().encode(t);
}

async function runWith(stdin: (() => AsyncIterable<Uint8Array>) | undefined, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const spies = [
    spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Exit(code ?? 0);
    }) as never),
    spyOn(console, "log").mockImplementation((...a: unknown[]) => void out.push(`${a.join(" ")}\n`)),
    spyOn(console, "error").mockImplementation((...a: unknown[]) => void err.push(`${a.join(" ")}\n`)),
    spyOn(process.stdout, "write").mockImplementation(((s: string) => out.push(s) > 0) as never),
  ];
  let code = 0;
  try {
    await main(argv, stdin);
  } catch (e) {
    if (!(e instanceof Exit)) throw e;
    code = e.code;
  } finally {
    for (const s of spies) s.mockRestore();
  }
  return { code, out: out.join(""), err: err.join("") };
}

const file = (name: string, text: string) => {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
};
const ch = () => session("s");
const DAY = 86_400_000;

function age(path: string, days: number) {
  const t = (Date.now() - days * DAY) / 1000;
  utimesSync(path, t, t);
}

test("with no command or a help flag the usage goes to stdout and the exit is 0; an unknown command exits 1", async () => {
  for (const argv of [[], ["help"], ["--help"], ["-h"]]) {
    const r = await run(...argv);
    expect([r.code, r.out.split("\n")[0]]).toEqual([0, `pairtty ${version}: generative UI for coding agents, OpenUI Lang drawn in the terminal`]);
  }
  const r = await run("draw");
  expect(r.code).toBe(1);
  expect(r.out).toContain("pairtty show [file|-]");
});

test("--version prints the binary's version and the plugin's, flagging a newer plugin", async () => {
  expect(await run("--version")).toEqual({ code: 0, out: `${version}\n`, err: "" });
  const plugin = join(dir, "plugin");
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  process.env.PAIRTTY_PLUGIN_ROOT = plugin;
  writeFileSync(join(plugin, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "pairtty", version }));
  expect((await run("-v")).out).toBe(`${version}\nplugin ${version}\n`);
  writeFileSync(join(plugin, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "pairtty", version: "99.0.0" }));
  expect((await run("--version")).out).toBe(`${version}\nplugin 99.0.0 (newer; run pairtty update)\n`);
});

test("an invalid --session name fails before the command runs", async () => {
  const r = await run("clear", "--session", "..");
  expect(r.code).toBe(1);
  expect(r.err).toStartWith('pairtty: invalid session name ".."');
  expect(r.out).toBe("");
});

test("show stores a program file with its title and prints the doc id second", async () => {
  const r = await run("show", file("a.oui", 'root = Text("hi")'), "--title=Plan");
  const [id] = listDocs(ch());
  expect(r).toEqual({ code: 0, out: `stored ${id} and no viewer is open (run \`pairtty view\` in a pane to see it)\n`, err: "" });
  expect(loadDoc(ch(), id!)).toMatchObject({ title: "Plan", baseDir: dir });
});

test("show --replace redraws a doc in place, and refuses a missing or unknown id", async () => {
  await run("show", file("a.oui", 'root = Text("v1")'));
  const [id] = listDocs(ch());
  expect((await run("show", file("b.oui", 'root = Text("v2")'), "--replace", id!)).code).toBe(0);
  expect(listDocs(ch())).toEqual([id!]);
  expect(loadDoc(ch(), id!)?.source).toContain("v2");
  expect(await run("show", file("c.oui", 'root = Text("x")'), "--replace")).toMatchObject({ code: 1, err: "pairtty: --replace needs a doc id\n" });
  const unknown = await run("show", file("c.oui", 'root = Text("x")'), "--replace", "20260101-000000-abcd");
  expect(unknown.code).toBe(1);
  expect(unknown.err).toStartWith("pairtty: ");
  expect(listDocs(ch())).toEqual([id!]);
});

test("show --stream draws stdin as it arrives and ends with the line and exit code show gives the same program", async () => {
  const r = await runWith(() => chunks("root = Te", 'xt("hi")\n'), "show", "--stream", "--title", "Plan");
  const [id] = listDocs(ch());
  expect(r).toEqual({ code: 0, out: `stored ${id} and no viewer is open (run \`pairtty view\` in a pane to see it)\n`, err: "" });
  expect(loadDoc(ch(), id!)).toEqual({
    id: id!,
    session: "s",
    title: "Plan",
    source: 'root = Text("hi")\n',
    baseDir: process.cwd(),
    createdAt: expect.any(String),
  });
});

test("show --stream reports a program that ends invalid as show does, exits 1, and keeps what it drew", async () => {
  const r = await runWith(() => chunks("root = Stack([a])\n", 'a = Nope("x")\n'), "show", "--stream", "-");
  expect(r).toEqual({ code: 1, out: "", err: "<stdin>:2: unknown component `Nope` (did you mean Code?); run `pairtty guide` for the list\n" });
  expect(listDocs(ch()).map((id) => loadDoc(ch(), id))).toMatchObject([{ source: 'root = Stack([a])\na = Nope("x")\n' }]);
});

test("show --stream with a file is an error that names both ways to show it, and reads nothing", async () => {
  const path = file("a.oui", 'root = Text("hi")');
  const r = await runWith(() => chunks("root = Text(1)"), "show", "--stream", path);
  expect(r).toEqual({
    code: 1,
    out: "",
    err: `pairtty: --stream draws a program as it arrives on stdin, and ${path} is already whole; run \`pairtty show ${path}\` or pipe it in\n`,
  });
  expect(listDocs(ch())).toEqual([]);
});

test("show reports an unreadable file, program errors with the file name, and warnings", async () => {
  const missing = join(dir, "missing.oui");
  expect(await run("show", missing)).toEqual({ code: 1, out: "", err: `pairtty: cannot read ${missing}: ENOENT\n` });
  const bad = file("bad.oui", "root = Nope()");
  const r = await run("show", bad);
  expect(r.code).toBe(1);
  expect(r.err).toStartWith(`${bad}:1: `);
  expect(listDocs(ch())).toEqual([]);
  const warned = file("warn.oui", 'root = Text("x")\nstray = Text("y")');
  const w = await run("show", warned);
  expect(w.code).toBe(0);
  expect(w.err).toBe(`${warned}:2: warning: \`stray\` is defined but not reachable from root\n`);
});

test("a broken config file stops show, guide, config and prune with each error on its own line", async () => {
  writeFileSync(process.env.PAIRTTY_CONFIG!, `[viewer]\nopen = "ghostty"\ntheme = "solarized"\n`);
  for (const argv of [["show", file("a.oui", 'root = Text("x")')], ["guide"], ["config"], ["prune"]]) {
    const r = await run(...argv);
    expect(r.code).toBe(1);
    expect(
      r.err
        .split("\n")
        .filter(Boolean)
        .map((l) => l.split(": ").slice(0, 3)),
    ).toEqual([
      ["pairtty", process.env.PAIRTTY_CONFIG!, "viewer.open"],
      ["pairtty", process.env.PAIRTTY_CONFIG!, "viewer.theme"],
    ]);
  }
  expect(listDocs(ch())).toEqual([]);
});

test("config prints the file's path and what it turns on and off", async () => {
  expect((await run("config")).out).toMatch(new RegExp(`^${process.env.PAIRTTY_CONFIG}\\nok: no file, so the defaults; `));
  writeFileSync(process.env.PAIRTTY_CONFIG!, `[viewer]\ntheme = "dark"\n`);
  expect((await run("config")).out).toEndWith("; dark theme\n");
});

test("guide prints the OpenUI Lang guide for the enabled components", async () => {
  const all = (await run("guide")).out;
  expect(all).toContain("Table");
  writeFileSync(process.env.PAIRTTY_CONFIG!, `[components]\nexclude = ["Table"]\n`);
  expect((await run("guide")).out.length).toBeLessThan(all.length);
});

test("view refuses a PAIRTTY_THEME it does not know before it starts", async () => {
  process.env.PAIRTTY_THEME = "neon";
  const r = await run("view");
  expect(r.code).toBe(1);
  expect(r.err).toStartWith("pairtty: PAIRTTY_THEME: ");
});

test("feedback prints pending items as JSON lines and consumes them unless --peek", async () => {
  mkdirSync(ch().dir, { recursive: true });
  appendFeedback(ch(), { docId: "d1" as DocId, kind: "ask", text: "one", at: "2026-11-28T00:00:00Z" });
  const peeked = await run("feedback", "--peek");
  expect(
    peeked.out
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l).text),
  ).toEqual(["one"]);
  expect(peekFeedbackQuietly(ch()).length).toBe(1);
  expect((await run("feedback")).out).toBe(peeked.out);
  expect(await run("feedback")).toEqual({ code: 0, out: "", err: "" });
});

test("feedback --wait exits 2 when nothing comes within the timeout, and a bad timeout is refused", async () => {
  expect(await run("feedback", "--wait", "--timeout", "0")).toEqual({ code: 2, out: "", err: "" });
  expect(await run("feedback", "--timeout", "soon")).toEqual({ code: 1, out: "", err: "pairtty: --timeout needs a number of seconds, got soon\n" });
  expect(await run("feedback", "--timeout", "-1")).toMatchObject({ code: 1 });
  expect(await run("feedback", "--wait", "--timeout")).toEqual({ code: 1, out: "", err: "pairtty: --timeout needs a number of seconds, got true\n" });
});

test("clear removes this session's docs", async () => {
  await run("show", file("a.oui", 'root = Text("x")'));
  expect(await run("clear")).toEqual({ code: 0, out: "cleared session s\n", err: "" });
  expect(listDocs(ch())).toEqual([]);
});

test("update refuses a malformed --version, and from source says there is no binary to replace", async () => {
  expect(await run("update", "--version", "latest")).toEqual({ code: 1, out: "", err: "pairtty: --version needs a release like v0.2.0, got latest\n" });
  expect(await run("update", "--version")).toEqual({ code: 1, out: "", err: "pairtty: --version needs a release like v0.2.0, got nothing\n" });
  const r = await run("update");
  expect(r.code).toBe(1);
  expect(r.err).toContain("so there is no binary to update");
});

function staleSession(name: string, docAges: number[]) {
  const s = session(name);
  mkdirSync(s.docs, { recursive: true });
  for (const [i, days] of docAges.entries()) {
    writeFileSync(
      join(s.docs, `d${i}.json`),
      JSON.stringify({ id: `d${i}`, session: name, title: "t", source: 'root = Text("x")', baseDir: "/", createdAt: "x" }),
    );
    age(join(s.docs, `d${i}.json`), days);
  }
  writeFileSync(s.meta, JSON.stringify({ cwd: "/" }));
  age(s.meta, Math.min(...docAges));
  return s;
}

test("prune with nothing idle says so with the configured age", async () => {
  expect((await run("prune")).out).toBe("no session or doc is idle for longer than 7d\n");
  writeFileSync(process.env.PAIRTTY_CONFIG!, `[store]\nprune = "12h"\n`);
  expect((await run("prune")).out).toBe("no session or doc is idle for longer than 12h\n");
});

test("prune --dry-run lists what would go, and prune removes it", async () => {
  const old = staleSession("old", [30, 20]);
  staleSession("busy", [30, 1]);
  expect((await run("prune", "--older-than", "7d", "--dry-run")).out.split("\n").filter(Boolean).sort()).toEqual([
    "would remove 1 doc from session busy",
    "would remove session old (2 docs)",
  ]);
  expect(existsSync(old.dir)).toBe(true);
  expect((await run("prune", "--older-than", "7d")).out.split("\n").filter(Boolean).sort()).toEqual([
    "removed 1 doc from session busy",
    "removed session old (2 docs)",
  ]);
  expect(existsSync(old.dir)).toBe(false);
  expect(readdirSync(session("busy").docs)).toEqual(["d1.json"]);
  staleSession("lone", [30]);
  expect((await run("prune", "--older-than", "7d")).out).toBe("removed session lone (1 doc)\n");
});

test("prune refuses an --older-than that is not a duration", async () => {
  expect(await run("prune", "--older-than", "1w")).toEqual({ code: 1, out: "", err: "pairtty: --older-than needs a duration like 30m, 12h or 7d, got 1w\n" });
  expect(await run("prune", "--older-than")).toEqual({ code: 1, out: "", err: "pairtty: --older-than needs a duration like 30m, 12h or 7d\n" });
});

test("licenses prints the third-party notices shipped with the binary", async () => {
  const r = await run("licenses");
  expect(r.code).toBe(0);
  expect(r.out).toBe(readFileSync(join(import.meta.dir, "../../../THIRD_PARTY_LICENSES.md"), "utf8"));
});
