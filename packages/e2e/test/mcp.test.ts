import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendFeedback, session as pairttySession } from "@pairtty/store/store";
import type { DocId } from "@pairtty/store/types";
import { ROOT } from "../../ui/test/helpers.ts";

const home = mkdtempSync(join(tmpdir(), "pairtty-mcp-"));
const prevHome = process.env.PAIRTTY_HOME;
process.env.PAIRTTY_HOME = home;
afterAll(() => {
  process.env.PAIRTTY_HOME = prevHome;
  rmSync(home, { recursive: true, force: true });
});

/** Talk to a real `pairtty mcp` process over stdio, one JSON-RPC message per line. */
async function session(messages: object[], waitFor: number) {
  const proc = Bun.spawn(["bun", join(ROOT, "packages/cli/src/cli.ts"), "mcp"], { stdin: "pipe", stdout: "pipe", env: { ...process.env, PAIRTTY_HOME: home, PAIRTTY_SESSION: "default" } });
  for (const m of messages) proc.stdin.write(JSON.stringify(m) + "\n");
  proc.stdin.flush();
  const replies: any[] = [];
  const reader = proc.stdout.getReader();
  let buf = "";
  while (replies.length < waitFor) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += new TextDecoder().decode(value);
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      replies.push(JSON.parse(buf.slice(0, nl)));
      buf = buf.slice(nl + 1);
    }
  }
  proc.kill();
  return replies.sort((a, b) => a.id - b.id);
}

const call = (id: number, name: string, args: object = {}) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

test("initialize, tools/list, render_ui errors and success, guide, clear", async () => {
  const r = await session(
    [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      call(3, "render_ui", { source: "root = Stack([a])\na = Txet(\"hi\")" }),
      call(4, "render_ui", { source: "root = Stack([a, pick])\na = Text(\"hi\")\npick = Choice(\"ok?\", [\"y\", \"n\"])" }),
      call(5, "get_ui_guide"),
      call(6, "clear_ui"),
      { jsonrpc: "2.0", id: 7, method: "nope" },
    ],
    7,
  );
  expect(r[0].result.serverInfo.name).toBe("pairtty");
  expect(r[1].result.tools.map((t: any) => t.name).sort()).toEqual(["await_feedback", "clear_ui", "get_ui_guide", "render_ui"]);
  expect(r[2].result.isError).toBe(true);
  expect(r[2].result.content[0].text).toContain("line 2: unknown component `Txet` (did you mean Text?)");
  expect(r[3].result.content[0].text).toMatch(/Rendered doc .*No viewer is running/s);
  expect(r[3].result.content[0].text).toContain("Statement ids: root, a, pick");
  expect(r[4].result.content[0].text).toContain("Flow(edges, nodes?, direction?, title?)");
  expect(r[5].result.content[0].text).toContain("Cleared");
  expect(r[6].error.code).toBe(-32601);
});

test("await_feedback blocks until feedback lands and returns docId + statementId", async () => {
  setTimeout(() => appendFeedback(pairttySession("default"), { docId: "d1" as DocId, statementId: "pick" as never, kind: "choice", value: ["y"], at: "now" }), 300);
  const started = Date.now();
  const [r] = await session([call(1, "await_feedback", { timeout_s: 5 })], 1);
  expect(Date.now() - started).toBeGreaterThan(250);
  expect(JSON.parse(r.result.content[0].text)).toEqual({ docId: "d1", statementId: "pick", kind: "choice", value: ["y"], at: "now" });
});
