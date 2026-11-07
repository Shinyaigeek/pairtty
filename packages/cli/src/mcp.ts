import { showSource, whereText } from "./show.ts";
import { guide } from "@pairtty/ui/guide";
import { formatErrors } from "@pairtty/ui/lang";
import { clearSession, waitFeedback, type Session } from "@pairtty/store/store";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Request = { jsonrpc: "2.0"; id?: number | string | null; method: string; params?: Record<string, unknown> };
type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const INSTRUCTIONS = `pairtty draws UI in a terminal pane the user opens themselves with \`pairtty view\`.
Use it only when the user asks to see something visually (a diagram, table, chart, comparison, a choice to click).
Never claim a pane or window was opened; pairtty never opens one. Call get_ui_guide once for the OpenUI Lang guide, then render_ui.`;

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: "text", text: t }], ...(isError ? { isError } : {}) });

type Tool = { description: string; inputSchema: Json; call(args: Record<string, unknown>, ch: Session, clientGone: AbortSignal): Promise<ToolResult> | ToolResult };

const tools: Record<string, Tool> = {
  render_ui: {
    description:
      "Render an OpenUI Lang program in the user's pairtty viewer (a terminal pane they opened). Call get_ui_guide first for the components. " +
      "Errors come back as `line N: message`: fix those statements and call again. Statement names are the statementId in feedback.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", description: "OpenUI Lang program; must define `root = Component(...)`" },
        title: { type: "string", description: "document title shown in the viewer header" },
        base_dir: { type: "string", description: "directory that relative Image paths resolve against (default: server cwd)" },
      },
      required: ["source"],
    },
    call(args, ch) {
      if (typeof args.source !== "string") return text("render_ui needs a `source` string", true);
      const r = showSource(ch, args.source, { baseDir: typeof args.base_dir === "string" ? args.base_dir : process.cwd(), title: typeof args.title === "string" ? args.title : undefined });
      if (!r.ok) return text(`pairtty rejected the program. Fix these statements and call render_ui again:\n${formatErrors(r.errors).replace(/^/gm, "line ")}`, true);
      const warn = r.warnings.length ? `\nWarnings:\n${formatErrors(r.warnings).replace(/^/gm, "line ")}` : "";
      return text(`Rendered doc ${r.doc.id}. ${whereText(ch, r.viewer)}\nStatement ids: ${r.statements.join(", ")}${warn}`);
    },
  },
  get_ui_guide: {
    description: "Return the pairtty guide: OpenUI Lang syntax, every component with its arguments, and examples.",
    inputSchema: { type: "object", properties: {} },
    call: () => text(guide()),
  },
  await_feedback: {
    description:
      "Wait for the user's response in the viewer: Choice answers, Input answers, comments on blocks, or free-form questions. " +
      "Returns JSON lines with docId, statementId (the statement name), kind (choice, input, comment, ask) and the text or chosen values.",
    inputSchema: {
      type: "object",
      properties: { timeout_s: { type: "number", description: "seconds to wait (default 300)" } },
    },
    async call(args, ch, clientGone) {
      const timeout = typeof args.timeout_s === "number" ? args.timeout_s : 300;
      const items = await waitFeedback(ch, timeout * 1000, { signal: clientGone });
      return text(items.length ? items.map((i) => JSON.stringify(i)).join("\n") : `No feedback within ${timeout}s.`);
    },
  },
  clear_ui: {
    description: "Remove every document and pending feedback from this agent's session.",
    inputSchema: { type: "object", properties: {} },
    call(_args, ch) {
      clearSession(ch);
      return text(`Cleared session ${ch.name}.`);
    },
  },
};

const PROTOCOL = "2025-06-18";

async function handle(req: Request, ch: Session, clientGone: AbortSignal): Promise<Json | undefined> {
  switch (req.method) {
    case "initialize":
      return {
        protocolVersion: typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "pairtty", version: "0.1.0" },
        instructions: INSTRUCTIONS,
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) };
    case "tools/call": {
      const name = String(req.params?.name ?? "");
      const tool = tools[name];
      if (!tool) throw Object.assign(new Error(`unknown tool ${name}`), { code: -32602 });
      return (await tool.call((req.params?.arguments as Record<string, unknown>) ?? {}, ch, clientGone)) as unknown as Json;
    }
    default:
      if (req.method.startsWith("notifications/")) return undefined;
      throw Object.assign(new Error(`method not found: ${req.method}`), { code: -32601 });
  }
}

export async function runMcp(ch: Session) {
  const send = (msg: Json) => process.stdout.write(JSON.stringify(msg) + "\n");
  const clientGone = new AbortController();
  const onLine = async (line: string) => {
    let req: Request;
    try {
      req = JSON.parse(line);
    } catch {
      return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
    }
    if (typeof req?.method !== "string") return send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } });
    const isRequest = req.id !== undefined && req.id !== null;
    try {
      const result = await handle(req, ch, clientGone.signal);
      if (isRequest) send({ jsonrpc: "2.0", id: req.id!, result: result ?? {} });
    } catch (e) {
      if (isRequest) send({ jsonrpc: "2.0", id: req.id!, error: { code: (e as { code?: number }).code ?? -32603, message: (e as Error).message } });
    }
  };
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of Bun.stdin.stream()) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) void onLine(line);
    }
  }
  clientGone.abort();
}
