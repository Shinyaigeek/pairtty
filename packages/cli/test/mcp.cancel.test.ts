import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendFeedback, peekFeedbackQuietly, session } from "@pairtty/store/store";

const CLI = join(import.meta.dir, "../src/cli.ts");
const item = (text: string) => ({ docId: "d1" as never, kind: "ask" as const, text, at: "2026-11-26T00:00:00Z" });
const texts = (items: unknown[]) => items.map((f) => (f as { text: string }).text);
const lines = (out: string) =>
  texts(
    out
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l)),
  );

const procs: Bun.Subprocess[] = [];
afterEach(() => {
  for (const p of procs.splice(0)) p.kill();
});

function sandbox() {
  const env = { ...process.env, PAIRTTY_HOME: mkdtempSync(join(tmpdir(), "pairtty-mcp-")), PAIRTTY_SESSION: "s" };
  const ch = () => {
    process.env.PAIRTTY_HOME = env.PAIRTTY_HOME;
    return session("s");
  };
  return { env, send: (text: string) => appendFeedback(ch(), item(text)), pending: () => texts(peekFeedbackQuietly(ch())) };
}

class Server {
  readonly replies: { id: number; result?: { content: { text: string }[] } }[] = [];
  readonly proc: Bun.Subprocess<"pipe", "pipe", "pipe">;
  constructor(env: Record<string, string | undefined>) {
    this.proc = Bun.spawn(["bun", CLI, "mcp"], { env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    procs.push(this.proc);
    void this.pump();
  }
  private async pump() {
    let buf = "";
    const decoder = new TextDecoder();
    for await (const chunk of this.proc.stdout) {
      buf += decoder.decode(chunk, { stream: true });
      for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
        this.replies.push(JSON.parse(buf.slice(0, nl)));
        buf = buf.slice(nl + 1);
      }
    }
  }
  /** Write the lines in one write, so the server reads them as one chunk. */
  write(...msgs: object[]) {
    this.proc.stdin.write(msgs.map((m) => JSON.stringify(m) + "\n").join(""));
    this.proc.stdin.flush();
  }
  async reply(id: number, ms = 10_000) {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(10)) {
      const r = this.replies.find((m) => m.id === id);
      if (r) return r;
    }
    throw new Error(`no reply to ${id} within ${ms} ms`);
  }
}

const ping = (id: number) => ({ jsonrpc: "2.0", id, method: "ping" });
const awaitFeedback = (id: number, timeout_s = 10) => ({
  jsonrpc: "2.0",
  id,
  method: "tools/call",
  params: { name: "await_feedback", arguments: { timeout_s } },
});
const cancel = (id: number) => ({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id } });

async function until(ok: () => boolean, ms = 10_000) {
  for (const end = Date.now() + ms; !ok(); await Bun.sleep(10)) if (Date.now() > end) throw new Error("timed out");
}

test("NoLossOnCancel holds: an await_feedback call and its cancel in one read leave the pending item for the next take", async () => {
  const t = sandbox();
  t.send("queued");
  const s = new Server(t.env);
  s.write(ping(1));
  await s.reply(1);
  s.write(awaitFeedback(2), cancel(2), ping(3));
  await s.reply(3);
  await Bun.sleep(300);
  expect(s.replies.some((r) => r.id === 2)).toBe(false);
  expect(t.pending()).toEqual(["queued"]);
});

test("NoLossOnCancel open hole: a cancel that reaches the server after its take neither stops the answer nor returns the item", async () => {
  const t = sandbox();
  const s = new Server(t.env);
  s.write(awaitFeedback(1));
  t.send("answer");
  // The server took the item; the user pressed Esc and the client cancels while the answer is on its way.
  await until(() => t.pending().length === 0);
  s.write(cancel(1), ping(2));
  await s.reply(2);
  // A client that cancelled ignores this answer, as MCP says it should, and the log no longer holds the item.
  expect(lines((await s.reply(1)).result!.content[0]!.text)).toEqual(["answer"]);
  expect(t.pending()).toEqual([]);
});

test("AtMostOnce holds: feedback sent while `pairtty feedback --wait` and await_feedback both wait reaches each item's agent once", async () => {
  const t = sandbox();
  const s = new Server(t.env);
  s.write(awaitFeedback(1), ping(2));
  await s.reply(2);
  const cli = Bun.spawn(["bun", CLI, "feedback", "--wait", "--timeout", "10"], { env: t.env, stdout: "pipe", stderr: "pipe" });
  procs.push(cli);
  await Bun.sleep(500);
  t.send("one");
  await Promise.race([s.reply(1), cli.exited]);
  t.send("two");
  const mcp = lines((await s.reply(1)).result!.content[0]!.text);
  const printed = lines(await new Response(cli.stdout).text());
  expect([...mcp, ...printed].sort()).toEqual(["one", "two"]);
});
